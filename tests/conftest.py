# ruff: noqa: E402  -- env var must be set before src imports (see _TEST_JWT_SECRET below)
"""Shared pytest fixtures for all tests."""

import asyncio
import base64 as _base64
import os
import struct as _struct
import zlib as _zlib
from collections.abc import AsyncGenerator, AsyncIterator, Awaitable, Callable, Iterator
from contextlib import ExitStack, asynccontextmanager, contextmanager
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

# Single source of truth for the test JWT secret.
# Set with os.environ[] (not setdefault) so it always wins over any value that
# might already be in the environment, and so every xdist worker process gets
# the same predictable value at import time — before settings is loaded.
_TEST_JWT_SECRET = "test-secret-key-min-32-chars-for-testing!"
os.environ["JWT_SECRET_KEY"] = _TEST_JWT_SECRET

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool
from sqlmodel import SQLModel

from rs_api.infrastructure.dependencies import (
    get_current_admin,
    get_current_company,
    get_current_user,
)
from rs_api.main import app
from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.security import get_password_hash, hash_token
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, InviteTokenStatus, JobStatus, UserRole
from rs_shared.models import (
    AccountDeletionToken,  # noqa: F401 -- force SQLModel registration before create_all
    ActivationToken,  # noqa: F401  -- force SQLModel registration before create_all
    Application,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    DataExportRequest,  # noqa: F401 -- Sprint 11 / #608
    InviteToken,
    Job,
    PasswordResetToken,  # noqa: F401
    RefreshToken,  # noqa: F401
    User,
)
from rs_shared.schemas import CompanyProfileCreate, UserCreate
from rs_shared.services.auth.registration import (
    CompanyRegistrationData,
    register_company_user,
)

_EMAIL_TASK_TARGETS = [
    "rs_shared.services.auth.registration.queue_email",
    "rs_shared.services.auth.candidate_registration.queue_email",
    "rs_shared.services.auth.password_reset.queue_email",
    "rs_shared.services.admin.companies.queue_email",
    "rs_shared.services.admin.company_approval.queue_email",
    "rs_shared.services.admin.invites.queue_email",
    "rs_shared.services.admin._job_close.queue_email",
    "rs_shared.services.admin.decline_email.queue_email",
    "rs_shared.services.admin.jobs_workflow.queue_email",
    "rs_shared.services.company.jobs.queue_email",
    "rs_shared.services.public.applications.queue_email",
    "rs_shared.services.public._application_helpers.queue_email",
    "rs_api.api.auth.activation.queue_email",
]


@pytest.fixture(scope="session", autouse=True)
def _fast_bcrypt_for_tests():
    """Reduce bcrypt cost factor in tests from 12 (~250ms) to 4 (~1ms).

    The default cost of 12 is fine for prod but multiplied across every
    test that creates a User (admin, company, candidate fixtures + the
    register / login / password-reset flows) it dominated local pytest
    runtime. Real bcrypt behavior is preserved (is_password_valid still
    works, hashes round-trip correctly) — we only lower the work factor.
    """
    import bcrypt

    _original = bcrypt.gensalt
    bcrypt.gensalt = lambda rounds=12, prefix=b"2b": _original(  # noqa: E731
        rounds=4, prefix=prefix
    )
    yield
    bcrypt.gensalt = _original


@pytest.fixture(autouse=True)
def mock_enqueue_email():
    """Patch queue_email in every service module for all tests.

    Stops tests reaching a real provider. Each service imports queue_email with
    'from rs_shared.core.tasks import ...', creating a local binding, so each
    module must be patched individually.

    Note this patches out the outbox write too, so tests asserting on
    email_outbox rows must not rely on this fixture — call queue_email (or the
    real service) against the session directly.
    """
    patches = [patch(target, new_callable=AsyncMock) for target in _EMAIL_TASK_TARGETS]
    for p in patches:
        p.start()
    yield
    for p in patches:
        p.stop()


# CV summary enqueue bindings. Module-level imports must be patched at
# their binding site; ``rs_shared.services.candidate.profile`` imports lazily inside
# the function so patching the source in ``rs_shared.core.tasks`` covers it.
_MATCH_TASK_TARGETS = [
    "rs_shared.core.tasks.enqueue_match_candidate_task",
    "rs_shared.services.public.applications.enqueue_match_candidate_task",
]


@pytest.fixture(autouse=True)
def mock_enqueue_matching():
    """Neutralize CV summary enqueues so unrelated flows (apply, resume upload)
    don't kick off a real background summary during tests.

    Tests that exercise the task itself call it directly and are unaffected.
    """
    patches = [patch(target, new_callable=AsyncMock) for target in _MATCH_TASK_TARGETS]
    for p in patches:
        p.start()
    yield
    for p in patches:
        p.stop()


@pytest.fixture(autouse=True)
def _provide_post_commit_hooks_context():
    """Establish an empty post-commit hooks contextvar for every test.

    Tests that bypass routes and call services directly never enter
    transactional() — without this, defer_after_commit() would raise
    RuntimeError. Tests that need the deferred hooks to actually execute
    (so that @patch mocks observe the calls) should still wrap their service
    call in transactional() inside the test body, where mocks are active.
    Tests that don't care whether the hook runs are unaffected.
    """
    from rs_shared.core.infrastructure.transactions import _post_commit_hooks

    token = _post_commit_hooks.set([])
    try:
        yield
    finally:
        _post_commit_hooks.reset(token)


@pytest.fixture
def mock_password_reset_rate_limit():
    """Disable the per-email password-reset rate limit in tests.

    The real implementation increments a Redis counter — across multiple test
    runs against a shared local Redis, a victim email accumulates count and
    the limit starts rejecting tokens, surfacing as flaky test failures.

    Not autouse: only the two test files that exercise the password-reset
    flow need this. Those files declare a module-level autouse fixture that
    pulls this one in (see tests/api/test_password_reset.py and
    tests/services/test_password_reset.py).
    """
    with patch(
        "rs_shared.services.auth.password_reset._per_email_rate_limit_ok",
        new_callable=AsyncMock,
        return_value=True,
    ):
        yield


def pytest_configure(config):
    config.addinivalue_line(
        "markers",
        "real_login_throttle: record/clear login-throttle rows for real "
        "(default: stubbed; see _login_throttle_uses_test_db)",
    )
    config.addinivalue_line(
        "markers",
        "real_invite_tokens: validate invite tokens against the DB for real "
        "(default: any token is valid; see mock_invite_tokens)",
    )


@pytest.fixture(autouse=True)
def _login_throttle_uses_test_db(request):
    """Point login throttling at the per-run test DB, writes stubbed by default.

    ``login_throttle`` opens its own sessions (a failed login rolls back the
    request's session), and the app's own session factory is bound to the base
    DB, not the per-run test DB — so it is redirected here for every test.
    Reads (``check_login_allowed``) always run for real. Writes are stubbed so
    unrelated tests that fail a login can't throttle later ones; tests about
    throttling itself opt in with ``@pytest.mark.real_login_throttle`` (rows
    are wiped by the ``test_db`` TRUNCATE).
    """
    from rs_shared.services.auth import _mfa_lockout, login_throttle, mfa_challenge

    with (
        patch.object(login_throttle, "_session_factory", lambda: TestSessionLocal),
        # The MFA code step reserves attempts and counts wrong codes through
        # its own sessions too.
        patch.object(mfa_challenge, "_session_factory", lambda: TestSessionLocal),
        patch.object(_mfa_lockout, "_session_factory", lambda: TestSessionLocal),
    ):
        if request.node.get_closest_marker("real_login_throttle"):
            yield
            return
        with (
            patch.object(
                login_throttle, "record_login_failure", new_callable=AsyncMock
            ),
            patch.object(
                login_throttle, "clear_login_failures", new_callable=AsyncMock
            ),
            patch.object(
                login_throttle, "clear_all_login_failures", new_callable=AsyncMock
            ),
        ):
            yield


@pytest.fixture(autouse=True)
def mock_invite_tokens(request):
    """Patch invite token functions for all tests.

    validate_invite_token is a no-op (any token is valid), so registration
    tests don't each need an invite row. Tests that want to test rejection
    configure the mock via the returned fixture value. Tests marked
    ``@pytest.mark.real_invite_tokens`` validate against the DB for real
    (build the rows with ``make_invite``); the fixture value is then None.
    """
    with ExitStack() as stack:
        stack.enter_context(
            patch(
                "rs_shared.services.admin.invites.generate_invite_token",
                new_callable=AsyncMock,
                return_value=(
                    "test-invite-token-raw",
                    "test-invite-token-abc123",
                    datetime(2099, 1, 1, tzinfo=timezone.utc),
                ),
            )
        )
        if request.node.get_closest_marker("real_invite_tokens"):
            yield None
            return
        mock_validate = stack.enter_context(
            patch(
                "rs_api.api.auth.registration.validate_invite_token",
                new_callable=AsyncMock,
            )
        )
        stack.enter_context(
            patch(
                "rs_api.api.auth.invites.validate_invite_token",
                new_callable=AsyncMock,
            )
        )
        yield mock_validate


@pytest.fixture(autouse=True)
def mock_storage_provider():
    """Patch storage provider for all tests — prevents real S3/disk uploads."""
    mock = MagicMock()
    mock.upload_file = AsyncMock(return_value="logos/test-logo.png")
    with patch(
        "rs_shared.services.auth.registration.get_storage_provider", return_value=mock
    ):
        yield mock


@pytest.fixture(autouse=True)
def mock_retention_storage():
    """Storage for the contract retention of company deletions, for all tests.

    A deleted approved company's contract is copied to ``retained/``
    (``services/admin/retained_documents.py``): download, upload, then delete
    the original. Registration's mock storage hands out one fixed key, which
    can't be downloaded and would repeat a unique ``storage_key``, so this
    store answers each upload with a fresh key. Tests that look at the files
    patch a real ``LocalStorageProvider`` over it.
    """
    mock = MagicMock()
    mock.download_file = AsyncMock(return_value=b"retained-bytes")
    mock.upload_file = AsyncMock(
        side_effect=lambda _data, name, _ct=None: f"{name}.{uuid4().hex}"
    )
    mock.delete_file = AsyncMock(return_value=True)
    with patch(
        "rs_shared.services.admin.retained_documents.get_storage_provider",
        return_value=mock,
    ):
        yield mock


_BASE_DATABASE_URL = os.environ.get(
    "DATABASE_URL",
    "postgresql+asyncpg://postgres:postgres@localhost:5432/rs_recruitment",
)

# Every run (solo or xdist) gets its own isolated database so tests never
# touch the dev DB. Solo runs use <dbname>_test; xdist workers use <dbname>_gw0 etc.
WORKER_ID = os.environ.get("PYTEST_XDIST_WORKER", "master")


def _per_worker_url(base_url: str, worker_id: str) -> str:
    suffix = "test" if worker_id == "master" else worker_id
    base, sep, dbname = base_url.rpartition("/")
    db_only, qs_sep, qs = dbname.partition("?")
    return f"{base}{sep}{db_only}_{suffix}{qs_sep}{qs}"


def _admin_url(base_url: str) -> str:
    """URL for the postgres maintenance DB — used to CREATE/DROP per-worker DBs."""
    base, sep, dbname = base_url.rpartition("/")
    _db_only, qs_sep, qs = dbname.partition("?")
    return f"{base}{sep}postgres{qs_sep}{qs}"


def _per_worker_dbname(base_url: str, worker_id: str) -> str:
    _, _, dbname = base_url.rpartition("/")
    db_only, _, _ = dbname.partition("?")
    suffix = "test" if worker_id == "master" else worker_id
    return f"{db_only}_{suffix}"


TEST_DATABASE_URL = _per_worker_url(_BASE_DATABASE_URL, WORKER_ID)

# Several test modules read DATABASE_URL directly at import time to build their
# own engines (tests/api/test_auth.py, tests/core/infrastructure/test_dependencies.py,
# etc.). Rewrite the env var here so those reads pick up the per-worker URL too.
os.environ["DATABASE_URL"] = TEST_DATABASE_URL

test_engine = create_async_engine(
    TEST_DATABASE_URL, echo=False, future=True, poolclass=NullPool
)

TestSessionLocal = async_sessionmaker(
    test_engine, class_=AsyncSession, expire_on_commit=False
)

# Every test-engine connection carries the running test's tag as its
# application_name, so wait_for_lock_waiter counts only the backends this test
# opened: not a connection an earlier test leaked, nor another pytest process
# or xdist worker on the same server.
_connection_tag = f"pytest-{os.getpid()}-0"
_tests_started = 0


@event.listens_for(test_engine.sync_engine, "do_connect")
def _tag_connection(_dialect, _conn_rec, _cargs, cparams) -> None:
    settings_ = dict(cparams.get("server_settings") or {})
    settings_["application_name"] = _connection_tag
    cparams["server_settings"] = settings_


@pytest.fixture(autouse=True)
def _tag_test_connections() -> None:
    global _connection_tag, _tests_started
    _tests_started += 1
    _connection_tag = f"pytest-{os.getpid()}-{_tests_started}"


@pytest.fixture(autouse=True)
async def _app_engine_closes_in_its_test_loop() -> AsyncIterator[None]:
    """Close the app's pooled engine at the end of every test, in its loop.

    App code that opens its own sessions (the post-commit email send, the
    login throttle, the replay nuke) uses the global pooled ``engine``
    unless a test points it elsewhere. Each test runs in a new event loop, so
    a connection pooled in one test and checked out in the next fails on
    checkout and is terminated with a ``Connection._cancel`` that never runs:
    an unraisable warning that fails whichever test the GC reports it in.
    """
    yield
    from rs_shared.core.infrastructure.database import engine

    await engine.dispose()


async def audit_rows(action: str) -> list[AuditLog]:
    """Committed audit rows with ``action``, oldest first, read in a fresh session."""
    async with TestSessionLocal() as s:
        rows = await s.execute(
            select(AuditLog)
            .where(AuditLog.action == action)  # pyright: ignore[reportArgumentType]
            .order_by(AuditLog.id)  # pyright: ignore[reportArgumentType]
        )
        return list(rows.scalars().all())


# --- The per-user session lock (#1252): race and lock-order helpers ---------
# A refresh takes FOR SHARE on the user row before rotating; every revocation
# takes FOR NO KEY UPDATE on it before touching refreshtoken rows.

_LOCK_CLAUSES = (" FOR UPDATE", " FOR NO KEY UPDATE", " FOR SHARE", " FOR KEY SHARE")


@contextmanager
def recorded_sql() -> Iterator[list[str]]:
    """Every statement sent through ``test_engine`` while the block runs."""
    statements: list[str] = []

    def _record(_conn, _cursor, statement, _params, _context, _many) -> None:
        statements.append(" ".join(statement.split()))

    event.listen(test_engine.sync_engine, "before_cursor_execute", _record)
    try:
        yield statements
    finally:
        event.remove(test_engine.sync_engine, "before_cursor_execute", _record)


def _locks_or_writes(sql: str) -> bool:
    verb = sql.split(None, 1)[0].upper()
    return verb in {"INSERT", "UPDATE", "DELETE"} or any(
        c in sql for c in _LOCK_CLAUSES
    )


def assert_profile_lock_first(statements: list[str]) -> None:
    """The CV flow's first statement that locks or writes is the candidate
    profile's ``FOR UPDATE`` (``lock_candidate_profile``): profile before any
    application row, so CV flows serialize per candidate and never deadlock."""
    acting = [s for s in statements if _locks_or_writes(s)]
    assert acting, statements
    first = acting[0]
    assert "FROM candidateprofile" in first and first.endswith(" FOR UPDATE"), acting


@asynccontextmanager
async def hold_profile_lock(profile_id: int) -> AsyncIterator[None]:
    """Hold ``candidateprofile`` row ``profile_id`` FOR UPDATE on a second
    connection while the block runs, as a concurrent CV flow would."""
    async with TestSessionLocal() as other:
        await other.execute(
            text("SELECT id FROM candidateprofile WHERE id = :id FOR UPDATE"),
            {"id": profile_id},
        )
        try:
            yield
        finally:
            await other.rollback()


def assert_session_lock_first(statements: list[str], mode: str) -> None:
    """The session lock is the flow's first statement that locks or writes,
    and a refreshtoken write follows it. Taking a token-row lock first
    deadlocks against a refresh, which holds the user row and then waits on
    its token row. ``mode``: "FOR SHARE" (rotation) or "FOR NO KEY UPDATE"."""
    acting = [s for s in statements if _locks_or_writes(s)]
    assert acting, statements
    first = acting[0]
    assert 'FROM "user"' in first and first.endswith(f" {mode}"), acting
    assert any(
        s.startswith(("DELETE FROM refreshtoken", "UPDATE refreshtoken"))
        for s in acting[1:]
    ), acting


async def wait_for_lock_waiter(timeout: float = 5.0) -> None:
    """Return once a connection this test opened is blocked on a lock."""
    loop = asyncio.get_running_loop()
    deadline = loop.time() + timeout
    async with TestSessionLocal() as s:
        while True:
            waiting = (
                await s.execute(
                    text(
                        "SELECT count(*) FROM pg_stat_activity"
                        " WHERE datname = current_database()"
                        " AND application_name = :tag AND pid <> pg_backend_pid()"
                        " AND wait_event_type = 'Lock'"
                    ),
                    {"tag": _connection_tag},
                )
            ).scalar_one()
            await s.commit()  # pg_stat_activity is snapshotted per transaction
            if waiting:
                return
            assert loop.time() < deadline, "nothing became blocked on a lock"
            await asyncio.sleep(0.02)


@asynccontextmanager
async def rotation_in_flight(raw_refresh: str) -> AsyncIterator[str]:
    """Another device's refresh, flushed but not committed: its old row is
    deleted and its new one inserted. Commits on exit; yields the new raw token."""
    from rs_shared.services.auth.session import refresh_user_tokens

    async with TestSessionLocal() as other:
        _, new_raw, _ = await refresh_user_tokens(raw_refresh, other)
        yield new_raw
        await other.commit()


def _is_session_lock(stmt: object) -> bool:
    arg = getattr(stmt, "_for_update_arg", None)
    return arg is not None and arg.key_share and not arg.read


@asynccontextmanager
async def pausing_after_session_lock(
    on_locked: Callable[[], Awaitable[None]],
) -> AsyncIterator[AsyncSession]:
    """A session that runs ``on_locked`` right after it takes the revoking
    side of the session lock, before anything else in its transaction."""
    async with TestSessionLocal() as session:
        real_execute = session.execute
        fired = False

        async def execute(stmt, *args, **kwargs):
            nonlocal fired
            result = await real_execute(stmt, *args, **kwargs)
            if not fired and _is_session_lock(stmt):
                fired = True
                await on_locked()
            return result

        session.execute = execute  # type: ignore[method-assign]
        yield session


def refresh_blocked_behind_the_lock(
    raw_refresh: str, out: dict
) -> Callable[[], Awaitable[None]]:
    """``on_locked`` callback: start a refresh of ``raw_refresh`` on another
    connection and return once it is blocked. It reads its token row before
    blocking, so that read is stale by the time it resumes. Sets
    ``out["task"]``; the task records ``out["result"]``: "rotated" or "refused"."""
    from rs_shared.services.auth.session import refresh_user_tokens
    from rs_shared.services.exceptions import InvalidCredentialsError

    async def _refresh() -> None:
        async with TestSessionLocal() as other:
            try:
                await refresh_user_tokens(raw_refresh, other)
                await other.commit()
                out["result"] = "rotated"
            except InvalidCredentialsError:
                out["result"] = "refused"

    async def on_locked() -> None:
        out["task"] = asyncio.create_task(_refresh())
        await wait_for_lock_waiter()

    return on_locked


@pytest.fixture(autouse=True)
def _health_checks_use_test_db(monkeypatch):
    """Point /health's database probe at the per-run test DB, uncached.

    The app's pooled ``engine`` was built before DATABASE_URL was pointed at
    the test DB and its connections outlive each test's event loop. The
    NullPool test engine has neither problem. The cache is cleared so one
    test's result never leaks into the next.
    """
    from rs_shared.core.infrastructure import health

    monkeypatch.setattr(health, "engine", test_engine)
    health.reset_cache()
    yield
    health.reset_cache()


async def _create_tables_once() -> None:
    """Create all tables on the per-worker DB. Called once per worker, not per test."""
    from sqlalchemy import text

    async with test_engine.begin() as conn:
        # Required before create_all can build the pgvector ``embedding`` columns
        # (the schema is built from models here, not via the alembic migration).
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
        await conn.run_sync(SQLModel.metadata.create_all)


@pytest.fixture(scope="session", autouse=True)
def setup_testing_environment():
    """Set up testing environment + isolated database before any tests run.

    Every run gets its own database (solo: <dbname>_test, xdist: <dbname>_gw0 …)
    so tests never touch the dev DB and workers cannot collide on cleanup.

    Table creation runs ONCE per worker — `create_all` is a no-op when tables
    exist but still does a metadata introspection roundtrip on every call, which
    adds up over hundreds of tests.
    """
    settings.testing = True

    import asyncio

    worker_dbname = _per_worker_dbname(_BASE_DATABASE_URL, WORKER_ID)
    admin_url = _admin_url(_BASE_DATABASE_URL)

    async def _create_db() -> None:
        engine = create_async_engine(
            admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool
        )
        try:
            async with engine.connect() as conn:
                from sqlalchemy import text

                await conn.execute(text(f'DROP DATABASE IF EXISTS "{worker_dbname}"'))
                await conn.execute(text(f'CREATE DATABASE "{worker_dbname}"'))
        finally:
            await engine.dispose()

    async def _drop_db() -> None:
        engine = create_async_engine(
            admin_url, isolation_level="AUTOCOMMIT", poolclass=NullPool
        )
        try:
            async with engine.connect() as conn:
                from sqlalchemy import text

                await conn.execute(
                    text(
                        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity"
                        f" WHERE datname = '{worker_dbname}'"
                    )
                )
                await conn.execute(text(f'DROP DATABASE IF EXISTS "{worker_dbname}"'))
        finally:
            await engine.dispose()

    asyncio.run(_create_db())
    asyncio.run(_create_tables_once())
    try:
        yield
    finally:
        asyncio.run(test_engine.dispose())
        asyncio.run(_drop_db())
        settings.testing = False


# Build the TRUNCATE statement once at import time — table list is constant.
_TRUNCATE_SQL: str | None = None


def _truncate_sql() -> str | None:
    """One-shot TRUNCATE for every SQLModel table, in dependency order.

    Returns None if there are no tables (defensive — shouldn't happen).
    RESTART IDENTITY resets sequences so IDs are stable across tests.
    CASCADE is defensive: with `sorted_tables` reversed it shouldn't fire,
    but it covers any future tables not yet in metadata's sort order.
    """
    global _TRUNCATE_SQL
    if _TRUNCATE_SQL is None:
        names = [f'"{t.name}"' for t in SQLModel.metadata.sorted_tables]
        if not names:
            return None
        _TRUNCATE_SQL = f"TRUNCATE {', '.join(names)} RESTART IDENTITY CASCADE"
    return _TRUNCATE_SQL


@pytest.fixture(scope="function")
async def test_db() -> AsyncGenerator[None, None]:
    """Reset DB state between tests via a single TRUNCATE statement.

    Replaces the prior per-test `metadata.create_all` (now session-scoped in
    `setup_testing_environment`) + N-table `delete()` loop. One TRUNCATE
    instead of N DELETEs cuts per-test cleanup from a linear-in-tables
    roundtrip count to a single statement.

    NOT autouse: pure-Pydantic / pure-template tests (e.g. `test_schemas.py`,
    `tests/templates/test_email.py`, `test_file_validation.py`) never touch
    the DB and shouldn't pay the TRUNCATE cost. Tests that DO touch the DB
    pull this in transitively via `session`, `admin_user`, `admin_client`,
    `company_client`, etc. — every fixture that writes to the DB declares
    `test_db` as a dependency. A direct test_db parameter is needed only by
    the handful of tests that bypass those fixtures and use `TestSessionLocal`
    inline.
    """
    yield
    sql = _truncate_sql()
    if sql is None:
        return
    from sqlalchemy import text

    async with test_engine.begin() as conn:
        await conn.execute(text(sql))


@pytest.fixture
async def session(test_db) -> AsyncGenerator[AsyncSession, None]:
    """Create a test database session.

    Each test gets a fresh session. Data is cleaned up via test_db fixture.
    """
    async with TestSessionLocal() as session:
        yield session


@pytest.fixture
def session_local_factory():
    """Provides the async session factory for tests that need direct session control.

    Use this instead of importing TestSessionLocal directly from conftest — a
    direct import violates the no-cross-test-import rule.
    """
    return TestSessionLocal


@pytest.fixture
def mock_s3_bucket():
    """Fixture providing mock S3 bucket configuration.

    Can be reused across multiple test files.
    """
    return {
        "bucket_name": "test-bucket",
        "region": "us-east-1",
    }


# ==================== User Fixtures ====================


def _make_company_profile_create(name: str) -> CompanyProfileCreate:
    return CompanyProfileCreate(
        name=name,
        company_id="123456789",
        address="רח׳ הדוגמה 1, תל אביב",
        contact_first_name="ישראל",
        contact_last_name="ישראלי",
        contact_mobile_phone="0501234567",
    )


def _make_png() -> bytes:
    """Generate a minimal valid 1×1 white PNG for use in tests."""

    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = _zlib.crc32(tag + data) & 0xFFFFFFFF
        return _struct.pack(">I", len(data)) + tag + data + _struct.pack(">I", crc)

    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", _struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
        + _chunk(b"IDAT", _zlib.compress(b"\x00\xff\xff\xff"))
        + _chunk(b"IEND", b"")
    )


FAKE_PNG: bytes = _make_png()
FAKE_LOGO: bytes = FAKE_PNG
FAKE_SIG_B64: str = _base64.b64encode(FAKE_PNG).decode()

# The coarse state a candidate sees for each internal application status, as
# the literal wire value. The one expected table for every candidate-facing
# test (mapping, API, export): spelled out here rather than derived from the
# code under test, and asserted to cover every status, so a new status fails
# until someone decides what candidates see for it.
CANDIDATE_STATE_BY_STATUS: dict[ApplicationStatus, str] = {
    ApplicationStatus.PENDING_ADMIN_REVIEW: "received",
    ApplicationStatus.PENDING_CONTACT: "in_process",
    ApplicationStatus.IN_ADMIN_REVIEW: "in_process",
    ApplicationStatus.APPROVED_BY_ADMIN: "in_process",
    ApplicationStatus.INTERVIEWING: "in_process",
    ApplicationStatus.OFFER: "in_process",
    ApplicationStatus.HIRED: "hired",
    ApplicationStatus.REJECTED_BY_COMPANY: "closed",
    ApplicationStatus.REJECTED_BY_ADMIN: "closed",
    ApplicationStatus.WITHDRAWN: "closed",
    ApplicationStatus.JOB_CLOSED: "closed",
}

_STRONG_PASSWORD = "SecurePass1!"


@pytest.fixture
async def company_user(test_db) -> User:
    """Create a pending (inactive) company user for testing."""
    async with TestSessionLocal() as session:
        user_data = UserCreate(
            email="company@test.com",
            password=_STRONG_PASSWORD,
            company_profile=_make_company_profile_create("Test Company"),
        )
        async with transactional(session):
            result = await register_company_user(
                user_data,
                session,
                FAKE_LOGO,
                "logo.png",
                CompanyRegistrationData(
                    logo_content_type="image/png",
                    agreement_signature=FAKE_SIG_B64,
                ),
            )
        return result.user


@pytest.fixture
async def approved_company_user(test_db) -> User:
    """Create an approved (active) company user for testing."""
    async with TestSessionLocal() as session:
        user_data = UserCreate(
            email="approved@test.com",
            password=_STRONG_PASSWORD,
            company_profile=_make_company_profile_create("Approved Company"),
        )
        async with transactional(session):
            result = await register_company_user(
                user_data,
                session,
                FAKE_LOGO,
                "logo.png",
                CompanyRegistrationData(
                    logo_content_type="image/png",
                    agreement_signature=FAKE_SIG_B64,
                ),
            )
        result.user.is_active = True
        await session.commit()
        return result.user


@pytest.fixture
async def company_profile(approved_company_user: User) -> CompanyProfile:
    """Get company profile for approved company user."""
    async with TestSessionLocal() as session:
        result = await session.execute(
            select(CompanyProfile).where(  # pyright: ignore[reportArgumentType]
                CompanyProfile.user_id == approved_company_user.id
            )
        )
        return result.scalar_one()


@pytest.fixture
async def admin_user(test_db) -> User:
    """Create an admin user for testing."""
    async with TestSessionLocal() as session:
        admin = User(
            email="admin@test.com",
            hashed_password=get_password_hash("adminpassword"),
            role=UserRole.ADMIN,
            is_active=True,
        )
        session.add(admin)
        await session.commit()
        await session.refresh(admin)
        return admin


@pytest.fixture
async def company_with_user(session: AsyncSession) -> CompanyProfile:
    """Create a company user and profile for service layer testing."""
    user = User(
        email="company@test.com",
        hashed_password="hashed",
        role=UserRole.COMPANY,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    assert user.id is not None

    company = CompanyProfile(
        user_id=user.id,
        name="Test Company",
        company_id="123456789",
        address="רח׳ הדוגמה 1, תל אביב",
        contact_email=user.email,
        contact_first_name="ישראל",
        contact_last_name="ישראלי",
        contact_mobile_phone="0501234567",
    )
    session.add(company)
    await session.commit()
    await session.refresh(company)
    assert company.id is not None
    return company


# ==================== Job Fixtures ====================


def _default_requirements() -> list[dict]:
    """A fresh requirements list — three entries, the schema's minimum.

    Built per call rather than copied from a module-level list: ``list(...)`` on
    a shared list is a shallow copy, so every Job in the suite would point at the
    same dicts and one test reaching into ``job.requirements[0]`` would corrupt
    the others. Under ``pytest -n auto`` that surfaces in whichever worker
    touches it next.
    """
    return [
        {"text": "5+ years Python experience"},
        {"text": "FastAPI fluency"},
        {"text": "PostgreSQL fundamentals"},
    ]


@pytest.fixture
def make_job() -> Callable[..., Job]:
    """Factory for an unsaved Job with every required column filled in.

    Complements the ``pending_job`` / ``published_job`` / ``closed_job``
    fixtures rather than replacing them. Reach for those first; reach for this
    when a test needs several jobs, a status they do not cover, or an object
    attached to the test's own ``session`` — theirs are created in a separate
    session and come back detached, so lazy attribute access on them fails.

    Centralised so the required-column set, and the minimum requirements count
    the schema validates, live in one place. A fixture rather than an importable
    helper because ``.claude/rules/tests.md`` forbids cross-test imports: tests
    reach shared setup through pytest, not by importing conftest.
    """

    def _make(
        company_id: int,
        status: JobStatus = JobStatus.PENDING_APPROVAL,
        **overrides: object,
    ) -> Job:
        fields: dict = {
            "company_id": company_id,
            "title": "Senior Python Developer",
            "short_description": "Senior Python role on a small backend team.",
            "description": "We are looking for a senior Python developer...",
            "requirements": _default_requirements(),
            "location": "Tel Aviv, Israel",
            "salary_min": 15000,
            "salary_max": 25000,
            "status": status,
        }
        fields.update(overrides)
        return Job(**fields)

    return _make


@pytest.fixture
def make_invite(admin_user: User) -> Callable[..., Awaitable[InviteToken]]:
    """Factory for a committed invite whose raw token is *token*.

    Committed (not flushed) because the API clients read through their own
    sessions. Defaults to a pending invite that never expires; override
    ``status`` / ``expires_at`` / any other column via keyword arguments.
    """

    async def _make(token: str, **fields) -> InviteToken:
        values = {
            "email": "company@example.com",
            "status": InviteTokenStatus.PENDING,
            "expires_at": datetime(2099, 1, 1, tzinfo=timezone.utc),
            **fields,
        }
        async with TestSessionLocal() as session:
            record = InviteToken(
                token_hash=hash_token(token),
                created_by_admin_id=admin_user.id,
                **values,
            )
            session.add(record)
            await session.commit()
            await session.refresh(record)
            return record

    return _make


@pytest.fixture
def make_application() -> Callable[..., Awaitable[Application]]:
    """Factory for a candidate plus their application to *job*, flushed.

    The pair is created together because that is how every caller needs it — an
    application is meaningless without a candidate, and tests that care about
    the candidate's own fields build it themselves instead.
    """

    async def _make(
        session: AsyncSession,
        job_id: int,
        email: str,
        status: ApplicationStatus = ApplicationStatus.PENDING_ADMIN_REVIEW,
    ) -> Application:
        candidate = CandidateProfile(
            full_name="מועמד", email=email, phone="050-0000000"
        )
        session.add(candidate)
        await session.flush()
        application = Application(
            job_id=job_id, candidate_id=candidate.id, status=status
        )
        session.add(application)
        await session.flush()
        return application

    return _make


@pytest.fixture
async def pending_job(company_profile: CompanyProfile) -> Job:
    """Create a pending job for testing."""
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Senior Python Developer",
            short_description="Senior Python role on a small backend team.",
            description="We are looking for a senior Python developer...",
            requirements=_default_requirements(),
            tags=["Remote", "Senior"],
            location="Tel Aviv, Israel",
            salary_min=15000,
            salary_max=25000,
            status=JobStatus.PENDING_APPROVAL,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return job


@pytest.fixture
async def published_job(company_profile: CompanyProfile) -> Job:
    """Create a published job for testing."""
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Senior Python Developer",
            short_description="Senior Python role on a small backend team.",
            description="We are looking for a senior Python developer...",
            requirements=_default_requirements(),
            tags=["Remote", "Senior"],
            location="Tel Aviv, Israel",
            salary_min=15000,
            salary_max=25000,
            status=JobStatus.PUBLISHED,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return job


@pytest.fixture
async def closed_job(company_profile: CompanyProfile) -> Job:
    """Create a closed job for testing."""
    async with TestSessionLocal() as session:
        job = Job(
            company_id=company_profile.id,
            title="Closed Position",
            short_description="An older role that has since been closed.",
            description="This position is closed",
            requirements=_default_requirements(),
            tags=[],
            location="N/A",
            salary_min=10000,
            salary_max=15000,
            status=JobStatus.CLOSED,
        )
        session.add(job)
        await session.commit()
        await session.refresh(job)
        return job


# ==================== Application Fixtures ====================


@pytest.fixture
async def candidate_profile(test_db) -> CandidateProfile:
    """Create a candidate profile for testing."""
    async with TestSessionLocal() as session:
        candidate = CandidateProfile(
            full_name="Jane Candidate",
            email="jane@candidate.com",
            phone="555-1234",
        )
        session.add(candidate)
        await session.commit()
        await session.refresh(candidate)
        return candidate


@pytest.fixture
async def application(
    published_job: Job, candidate_profile: CandidateProfile
) -> Application:
    """Create a NEW application linking a candidate to a published job."""
    async with TestSessionLocal() as session:
        app_obj = Application(
            job_id=published_job.id,
            candidate_id=candidate_profile.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        )
        session.add(app_obj)
        await session.commit()
        await session.refresh(app_obj)
        return app_obj


# ==================== API Client Fixtures ====================


async def override_get_session():
    """Override get_session dependency for tests."""
    async with TestSessionLocal() as session:
        yield session


def _apply_admin_overrides(admin_user: User) -> None:
    async def _current_user(
        credentials=None,  # noqa: ARG001
        session=None,  # noqa: ARG001
    ):
        return admin_user

    app.dependency_overrides[get_current_user] = _current_user
    app.dependency_overrides[get_current_admin] = _current_user


def _apply_company_overrides(company_user: User) -> None:
    async def _current_company():
        async with TestSessionLocal() as session:
            user = (
                await session.execute(
                    select(User).where(User.id == company_user.id)  # pyright: ignore[reportArgumentType]
                )
            ).scalar_one()
            company_profile = (
                await session.execute(
                    select(CompanyProfile).where(  # pyright: ignore[reportArgumentType]
                        CompanyProfile.user_id == user.id
                    )
                )
            ).scalar_one()
            return (user, company_profile)

    app.dependency_overrides[get_current_company] = _current_company


async def _make_client() -> AsyncGenerator[AsyncClient, None]:
    """Yield an AsyncClient bound to the FastAPI app under test.

    Caller is responsible for setting any auth dependency overrides BEFORE
    awaiting this generator's first yield, and the fixture wrapper handles
    tearing them down afterwards.
    """
    app.dependency_overrides[get_session] = override_get_session
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


@pytest.fixture
async def company_client(
    approved_company_user: User,
) -> AsyncGenerator[AsyncClient, None]:
    """Test client authenticated as a company user."""
    _apply_company_overrides(approved_company_user)
    async for client in _make_client():
        yield client


@pytest.fixture
async def admin_client(admin_user: User) -> AsyncGenerator[AsyncClient, None]:
    """Test client authenticated as an admin user."""
    _apply_admin_overrides(admin_user)
    async for client in _make_client():
        yield client


@pytest.fixture
async def public_client() -> AsyncGenerator[AsyncClient, None]:
    """Test client without authentication (for public endpoints)."""
    async for client in _make_client():
        yield client


# Legacy alias for backward compatibility
@pytest.fixture
async def client(company_client: AsyncClient) -> AsyncClient:
    """Legacy alias for company_client."""
    return company_client


@pytest.fixture
async def unauthenticated_client(test_db) -> AsyncGenerator[AsyncClient, None]:
    """Client with no auth dependency overrides.

    Use to verify protected endpoints return 401 when called without a token.
    The session override IS applied so the request reaches the auth guard
    instead of failing at DB acquisition.
    """
    app.dependency_overrides.clear()
    app.dependency_overrides[get_session] = override_get_session
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


@pytest.fixture
async def company_role_client(
    approved_company_user: User,
) -> AsyncGenerator[AsyncClient, None]:
    """Client authenticated as a COMPANY-role user (NOT admin).

    Use to verify admin-only endpoints return 403 when called with a
    valid token whose user has the wrong role. The `get_current_user`
    dep is overridden so the admin guard fires the role check.
    """

    async def _current_user(
        credentials=None,  # noqa: ARG001
        session=None,  # noqa: ARG001
    ):
        return approved_company_user

    app.dependency_overrides[get_current_user] = _current_user
    async for client in _make_client():
        yield client


@pytest.fixture
async def candidate_role_client() -> AsyncGenerator[AsyncClient, None]:
    """Client authenticated as a CANDIDATE-role user (NOT admin).

    The candidate counterpart of ``company_role_client``, for admin-only
    endpoints' 403 tests.
    """
    candidate = User(
        email="cand@test.com",
        hashed_password="x",
        role=UserRole.CANDIDATE,
        is_active=True,
    )

    async def _current_user(
        credentials=None,  # noqa: ARG001
        session=None,  # noqa: ARG001
    ):
        return candidate

    app.dependency_overrides[get_current_user] = _current_user
    async for client in _make_client():
        yield client


# --- DOCX samples for the upload guard (``extraction/docx_guard.py``) ----


def make_docx(text: str = "Dana Cohen, product manager") -> bytes:
    """A real Word document (python-docx), the kind a candidate uploads."""
    import io

    from docx import Document

    document = Document()
    document.add_paragraph(text)
    buf = io.BytesIO()
    document.save(buf)
    return buf.getvalue()


def make_docx_bomb(inflated_mb: int = 64) -> bytes:
    """A structurally valid DOCX whose ``word/document.xml`` inflates to
    ``inflated_mb`` MB from a few hundred KB: the shape that OOM-killed the
    worker. Streamed, so building it costs no memory."""
    import io
    import zipfile

    source = zipfile.ZipFile(io.BytesIO(make_docx()))
    out = io.BytesIO()
    chunk = b"<w:p><w:r><w:t>a</w:t></w:r></w:p>" * 30_000  # ~1 MB
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as bomb:
        for info in source.infolist():
            if info.filename != "word/document.xml":
                bomb.writestr(info.filename, source.read(info.filename))
        with bomb.open("word/document.xml", "w", force_zip64=True) as member:
            for _ in range(inflated_mb):
                member.write(chunk)
    return out.getvalue()
