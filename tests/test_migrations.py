"""Execution tests for data migrations.

`alembic upgrade --sql` proves a migration's SQL renders; it does not prove the
statements select the rows they are meant to. A data migration that matches
nothing — a stale enum literal, a renamed column, a join that silently excludes
everything — produces exactly the same clean output as one that worked. These
tests seed the state a migration is written to repair and run its real
statements against it.

Schema-only migrations are not covered here: dev and test build the schema from
``create_all`` rather than by running the chain (.claude/rules/migrations.md),
so the DDL those migrations emit is verified by the model tests instead.
"""

import importlib.util
import re
import subprocess
import sys
from collections.abc import Callable
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import ModuleType

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import (
    _STATUS_SORT_ORDER,
    ApplicationStatus,
    JobStatus,
    UserRole,
)
from rs_shared.models import (
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    Job,
    User,
)

_VERSIONS = Path(__file__).resolve().parents[1] / "alembic" / "versions"


def _load_migration(stem: str) -> ModuleType:
    """Import a migration by file stem.

    Alembic's versions directory is not a package, so it cannot be imported
    normally — but loading by path lets a test run the migration's own SQL
    constants rather than a copy that can drift from them.
    """
    path = next(_VERSIONS.glob(f"{stem}_*.py"), None)
    assert path is not None, (
        f"no migration matching {stem}_*.py in {_VERSIONS}. If it was renamed "
        "or squashed, update the revision this test references."
    )
    spec = importlib.util.spec_from_file_location(stem, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _newest_migration_defining(*attrs: str) -> ModuleType:
    """The latest revision in the chain that actually defines all of *attrs*.

    Walking the real chain rather than hardcoding a revision means that when
    the trigger is next changed — which requires a new migration — this
    resolves to that one instead of failing against the superseded copy.

    The match is on the attributes being present, not on the file mentioning
    them: a later migration that drops or renames the trigger would contain the
    name without defining the constants, and returning it would fail the caller
    with an opaque AttributeError instead of the drift message it exists to
    give. The text check is only a cheap prefilter to avoid importing every
    revision in the chain.
    """
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    root = Path(__file__).resolve().parents[1]
    script = ScriptDirectory.from_config(Config(str(root / "alembic.ini")))
    for revision in script.walk_revisions():  # newest first
        if not revision.path:
            continue
        source = Path(revision.path).read_text()
        if not all(attr in source for attr in attrs):
            continue
        module = _load_migration(revision.revision)
        if all(hasattr(module, attr) for attr in attrs):
            return module
    raise AssertionError(f"no migration defines all of {attrs}")


def test_the_migration_chain_has_exactly_one_head():
    """Two PRs that each add a migration on the same parent pass on their own
    and fork the chain once both are merged. The deploy's migrate gate upgrades
    to "head", which refuses to run with two heads, so every deploy would fail
    there. Point the newer migration's down_revision at the other one.
    """
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    root = Path(__file__).resolve().parents[1]
    script = ScriptDirectory.from_config(Config(str(root / "alembic.ini")))
    heads = script.get_heads()
    assert len(heads) == 1, f"alembic has {len(heads)} heads: {sorted(heads)}"


def _sql_equal(left: str, right: str) -> bool:
    """Compare SQL ignoring only indentation and blank lines."""

    def norm(sql: str) -> list[str]:
        return [line.strip() for line in sql.strip().splitlines() if line.strip()]

    return norm(left) == norm(right)


def test_trigger_ddl_matches_the_migration_that_installs_it():
    """The model and the migration must not drift apart.

    The trigger is defined twice on purpose — the model's copy is what
    ``create_all`` installs for dev and test, the migration's is what production
    gets, and a migration has to stay frozen so replaying history does not apply
    whatever the model says today. The cost of that duplication is that a
    one-sided edit would leave dev and test enforcing a different rule from
    production, silently, in the environment nobody can inspect.

    If this fails because you changed the trigger: add a new migration carrying
    the new definition. This test will then resolve to it.
    """
    from rs_shared.models import jobs as model

    migration = _newest_migration_defining(
        "CLOSED_AT_FUNCTION_SQL", "CLOSED_AT_TRIGGER_SQL"
    )

    assert _sql_equal(migration.CLOSED_AT_FUNCTION_SQL, model.CLOSED_AT_FUNCTION_SQL)
    assert _sql_equal(migration.CLOSED_AT_TRIGGER_SQL, model.CLOSED_AT_TRIGGER_SQL)


async def _job(
    session: AsyncSession,
    make_job: Callable[..., Job],
    company_id: int,
    status: JobStatus,
) -> Job:
    """A flushed job in *status*, titled so failures name the row that surprised you."""
    job = make_job(company_id, status, title=f"{status.value} role")
    session.add(job)
    await session.flush()
    return job


@pytest.mark.asyncio
async def test_sweep_stranded_active_applications(
    session: AsyncSession, company_with_user: CompanyProfile, make_job, make_application
):
    """b8d1f04e37a2 repairs exactly the stranded rows and nothing else."""
    migration = _load_migration("b8d1f04e37a2")

    closed = await _job(session, make_job, company_with_user.id, JobStatus.CLOSED)
    published = await _job(session, make_job, company_with_user.id, JobStatus.PUBLISHED)

    stranded = await make_application(
        session, closed.id, "stranded@test.com", ApplicationStatus.PENDING_ADMIN_REVIEW
    )
    stranded_late = await make_application(
        session, closed.id, "offer@test.com", ApplicationStatus.OFFER
    )
    # Must be left alone: a terminal outcome on the same closed job, and an
    # in-flight application on a job that is still open.
    hired = await make_application(
        session, closed.id, "hired@test.com", ApplicationStatus.HIRED
    )
    already_swept = await make_application(
        session, closed.id, "swept@test.com", ApplicationStatus.JOB_CLOSED
    )
    live = await make_application(
        session, published.id, "live@test.com", ApplicationStatus.INTERVIEWING
    )
    await session.commit()

    await session.execute(text(migration.AUDIT_SQL))
    await session.execute(text(migration.SWEEP_SQL))
    await session.commit()

    for app in (stranded, stranded_late, hired, already_swept, live):
        await session.refresh(app)

    assert stranded.status == ApplicationStatus.JOB_CLOSED
    assert stranded_late.status == ApplicationStatus.JOB_CLOSED
    assert hired.status == ApplicationStatus.HIRED
    assert already_swept.status == ApplicationStatus.JOB_CLOSED
    assert live.status == ApplicationStatus.INTERVIEWING


@pytest.mark.asyncio
async def test_sweep_writes_one_audit_row_per_repaired_application(
    session: AsyncSession, company_with_user: CompanyProfile, make_job, make_application
):
    """The sweep is a silent bulk edit to candidate data — it must leave a trail."""
    migration = _load_migration("b8d1f04e37a2")

    closed = await _job(session, make_job, company_with_user.id, JobStatus.CLOSED)
    stranded = await make_application(
        session, closed.id, "audit@test.com", ApplicationStatus.APPROVED_BY_ADMIN
    )
    await make_application(
        session, closed.id, "hired2@test.com", ApplicationStatus.HIRED
    )
    await session.commit()

    await session.execute(text(migration.AUDIT_SQL))
    await session.execute(text(migration.SWEEP_SQL))
    await session.commit()

    rows = list(
        (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.target_type == "Application",  # pyright: ignore[reportArgumentType]
                    AuditLog.action == "application.status_change",  # pyright: ignore[reportArgumentType]
                )
            )
        )
        .scalars()
        .all()
    )

    assert len(rows) == 1  # only the stranded row, not the HIRED one
    assert rows[0].target_id == stranded.id
    assert rows[0].actor_user_id is None  # system-initiated, as the purge does
    assert "JOB_CLOSED (backfill:" in (rows[0].detail or "")
    assert str(closed.id) in (rows[0].detail or "")


@pytest.mark.asyncio
async def test_sweep_is_idempotent(
    session: AsyncSession, company_with_user: CompanyProfile, make_job, make_application
):
    """A re-run must not re-sweep or duplicate audit rows.

    The migrate gate runs as a one-off ECS task; a retry after a transient
    failure re-runs the whole revision.
    """
    migration = _load_migration("b8d1f04e37a2")

    closed = await _job(session, make_job, company_with_user.id, JobStatus.CLOSED)
    await make_application(
        session, closed.id, "idem@test.com", ApplicationStatus.PENDING_ADMIN_REVIEW
    )
    await session.commit()

    for _ in range(2):
        await session.execute(text(migration.AUDIT_SQL))
        await session.execute(text(migration.SWEEP_SQL))
        await session.commit()

    audit_rows = list(
        (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.target_type == "Application",  # pyright: ignore[reportArgumentType]
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audit_rows) == 1


@pytest.mark.asyncio
async def test_swept_rows_become_purgeable_again(
    session: AsyncSession, company_with_user: CompanyProfile, make_job, make_application
):
    """The point of the sweep: restore these candidates to the retention policy.

    Left active, they would be preserved forever by the (correct) rule that an
    in-flight application holds its candidate back.
    """
    from unittest.mock import AsyncMock, patch

    from rs_shared.services.admin.candidates import (
        CANDIDATE_RETENTION_DAYS,
        purge_expired_candidates,
    )

    migration = _load_migration("b8d1f04e37a2")

    closed = await _job(session, make_job, company_with_user.id, JobStatus.CLOSED)
    await make_application(
        session, closed.id, "expired@test.com", ApplicationStatus.PENDING_ADMIN_REVIEW
    )
    closed.closed_at = datetime.now(timezone.utc) - timedelta(
        days=CANDIDATE_RETENTION_DAYS + 30
    )
    session.add(closed)
    await session.commit()

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0  # held back while active

        await session.execute(text(migration.AUDIT_SQL))
        await session.execute(text(migration.SWEEP_SQL))
        await session.commit()

        assert await purge_expired_candidates(session) == 1


# ---------------------------------------------------------------------------
# Every model table must be created by some migration (#1058)
# ---------------------------------------------------------------------------

_CREATE_TABLE_PATTERNS = (
    re.compile(r"""create_table\(\s*["']([a-z_]+)["']"""),
    re.compile(r"""CREATE TABLE (?:IF NOT EXISTS )?"?([a-z_]+)"?""", re.IGNORECASE),
)


def _tables_created_by_migrations() -> set[str]:
    created: set[str] = set()
    for path in _VERSIONS.glob("*.py"):
        source = path.read_text()
        for pattern in _CREATE_TABLE_PATTERNS:
            created.update(pattern.findall(source))
    return created


def test_every_model_table_is_created_by_a_migration():
    """A model without a migration exists in dev and test (create_all) but not
    on a database built from the chain. That is how activationtoken,
    refreshtoken and audit_log existed on prod only thanks to a one-time
    create_all, and why the chain could not run from empty (#1058).

    The mirror case, a migration-only table, is the email_quota lesson in
    .claude/rules/migrations.md: add the model too.
    """
    from sqlmodel import SQLModel

    import rs_shared.models  # noqa: F401  (registers every table)

    missing = set(SQLModel.metadata.tables) - _tables_created_by_migrations()
    assert not missing, (
        f"model tables no migration creates: {sorted(missing)}. Add a "
        "migration that creates them (see d84645c6404c for one inserted "
        "mid-chain)."
    )


# ---------------------------------------------------------------------------
# d84645c6404c: tables that were only ever built by create_all
# ---------------------------------------------------------------------------

_BOOTSTRAP_SCHEMA = "bootstrap_check"


async def _columns(session: AsyncSession, schema: str, table: str) -> set[str]:
    rows = await session.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = :s AND table_name = :t"
        ),
        {"s": schema, "t": table},
    )
    return set(rows.scalars())


@pytest.mark.asyncio
async def test_bootstrap_tables_are_created_in_their_mid_chain_shape(
    session: AsyncSession,
):
    """On an empty schema the migration creates the three tables as they were
    when c4d2a8f1e9b7 first needed them, with the constraint and index names
    later migrations refer to."""
    migration = _load_migration("d84645c6404c")
    try:
        await session.execute(text(f"CREATE SCHEMA {_BOOTSTRAP_SCHEMA}"))
        # Only this schema on the path, so to_regclass can't see the test DB's
        # create_all tables and the FK resolves to this schema's "user".
        await session.execute(text(f"SET LOCAL search_path TO {_BOOTSTRAP_SCHEMA}"))
        await session.execute(text('CREATE TABLE "user" (id SERIAL PRIMARY KEY)'))
        for statement in migration.ALL_DDL:
            await session.execute(text(statement))

        s = _BOOTSTRAP_SCHEMA
        assert await _columns(session, s, "activationtoken") == {
            "id", "token", "company_user_id", "created_at", "expires_at", "used",
        }  # fmt: skip
        assert await _columns(session, s, "refreshtoken") == {
            "id", "token_hash", "user_id", "expires_at", "is_revoked", "created_at",
        }  # fmt: skip
        assert await _columns(session, s, "audit_log") == {
            "id", "actor_user_id", "action", "target_type", "target_id",
            "detail", "ip_address", "created_at",
        }  # fmt: skip

        names = set(
            (
                await session.execute(
                    text(
                        "SELECT indexname FROM pg_indexes WHERE schemaname = :s "
                        "UNION SELECT conname FROM pg_constraint c "
                        "JOIN pg_namespace n ON n.oid = c.connamespace "
                        "WHERE n.nspname = :s"
                    ),
                    {"s": s},
                )
            ).scalars()
        )
        assert {
            "ix_activationtoken_token",  # dropped by c57f61e2f435
            "ix_activationtoken_company_user_id",  # renamed by 8dbec9f8ada3
            "activationtoken_company_user_id_fkey",  # recreated by c4d2a8f1e9b7
            "refreshtoken_user_id_fkey",  # recreated by c4d2a8f1e9b7
            "ix_refreshtoken_token_hash",
            "ix_audit_log_created_at",
        } <= names
    finally:
        await session.rollback()  # DDL is transactional: the schema goes too


@pytest.mark.asyncio
async def test_bootstrap_migration_leaves_existing_tables_untouched(
    session: AsyncSession,
):
    """A database that already has the tables (here: today's create_all shape,
    where the old token/company_user_id columns no longer exist) is left alone
    rather than failing on the mid-May index statements."""
    migration = _load_migration("d84645c6404c")
    for statement in migration.ALL_DDL:
        await session.execute(text(statement))

    columns = await _columns(session, "public", "activationtoken")
    assert {"token_hash", "user_id"} <= columns
    assert "token" not in columns and "company_user_id" not in columns


@pytest.mark.asyncio
async def test_normalize_audit_user_target_type(session: AsyncSession):
    """c3e9a7d51f20 rewrites 'user' targets to 'User' and touches nothing else."""
    migration = _load_migration("c3e9a7d51f20")
    now = datetime.now(timezone.utc)
    for target_type in ("user", "User", "job"):
        session.add(
            AuditLog(
                actor_user_id=None,
                action="test.normalize",
                target_type=target_type,
                target_id=1,
                created_at=now,
            )
        )
    await session.commit()

    await session.execute(text(migration.NORMALIZE_SQL))
    await session.commit()

    types = sorted(
        (
            await session.execute(
                select(AuditLog.target_type).where(
                    AuditLog.action == "test.normalize"  # pyright: ignore[reportArgumentType]
                )
            )
        )
        .scalars()
        .all()
    )
    assert types == ["User", "User", "job"]


# ── e5a1c7d93b04: application stages ─────────────────────────────────────────
#
# The test DB is built by create_all from the model enum, which already holds
# the new labels, so the migration's ALTER TYPE would be a no-op there. Instead
# the pre-migration type is rebuilt in a scratch schema (search_path decides
# which ``applicationstatus`` the migration's unqualified DDL hits) and the
# migration's own statements run against that.

_STAGES_REVISION = "e5a1c7d93b04"
_NEW_STAGES = ("PENDING_CONTACT", "IN_ADMIN_REVIEW")
_SCRATCH_SCHEMA = "scratch_stages_mig"


async def _scratch_labels(session: AsyncSession) -> list[str]:
    result = await session.execute(
        text(
            "SELECT e.enumlabel FROM pg_enum e "
            "JOIN pg_type t ON e.enumtypid = t.oid "
            "JOIN pg_namespace n ON t.typnamespace = n.oid "
            "WHERE t.typname = 'applicationstatus' AND n.nspname = :schema "
            "ORDER BY e.enumsortorder"
        ),
        {"schema": _SCRATCH_SCHEMA},
    )
    return list(result.scalars().all())


@pytest.mark.asyncio
async def test_application_stages_added_at_the_intended_positions(
    session: AsyncSession,
):
    """Both labels land before APPROVED_BY_ADMIN, in model order, and keep rows."""
    migration = _load_migration(_STAGES_REVISION)
    before = [s.value for s in _STATUS_SORT_ORDER if s.value not in _NEW_STAGES]
    labels = ", ".join(f"'{label}'" for label in before)
    await session.execute(text(f"CREATE SCHEMA {_SCRATCH_SCHEMA}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_SCRATCH_SCHEMA}"))
        await session.execute(text(f"CREATE TYPE applicationstatus AS ENUM ({labels})"))
        await session.execute(
            text("CREATE TABLE app_probe (id int, status applicationstatus)")
        )
        await session.execute(
            text(
                "INSERT INTO app_probe VALUES (1, 'PENDING_ADMIN_REVIEW'), (2, 'HIRED')"
            )
        )
        assert await _scratch_labels(session) == before

        for statement in migration.ADD_VALUE_STATEMENTS:
            await session.execute(text(statement))

        # The model's order is the intended one, and prod gets exactly it.
        assert await _scratch_labels(session) == [s.value for s in _STATUS_SORT_ORDER]
        labels_now = await _scratch_labels(session)
        approved = labels_now.index("APPROVED_BY_ADMIN")
        assert labels_now[approved - 2 : approved] == list(_NEW_STAGES)

        # Re-running is a no-op (IF NOT EXISTS): same labels, same order.
        for statement in migration.ADD_VALUE_STATEMENTS:
            await session.execute(text(statement))
        assert await _scratch_labels(session) == [s.value for s in _STATUS_SORT_ORDER]

        # Existing rows are untouched.
        rows = (
            await session.execute(
                text("SELECT id, status::text FROM app_probe ORDER BY id")
            )
        ).all()
        assert [tuple(r) for r in rows] == [(1, "PENDING_ADMIN_REVIEW"), (2, "HIRED")]
    finally:
        await session.rollback()
        await session.execute(text(f"DROP SCHEMA IF EXISTS {_SCRATCH_SCHEMA} CASCADE"))
        await session.commit()


def test_application_stages_downgrade_warns_and_does_not_raise(caplog):
    migration = _load_migration(_STAGES_REVISION)
    with caplog.at_level("WARNING"):
        migration.downgrade()
    message = " ".join(r.getMessage() for r in caplog.records)
    assert "UPDATE application SET status='PENDING_ADMIN_REVIEW'" in message
    assert "PENDING_CONTACT" in message and "IN_ADMIN_REVIEW" in message


def test_application_stages_render_offline():
    """``upgrade --sql`` prints both statements (no bind result is used)."""
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "alembic",
            "upgrade",
            f"a7c4e91b2d58:{_STAGES_REVISION}",
            "--sql",
        ],
        cwd=Path(__file__).resolve().parents[1],
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    for value in _NEW_STAGES:
        assert (
            f"ALTER TYPE applicationstatus ADD VALUE IF NOT EXISTS '{value}' "
            "BEFORE 'APPROVED_BY_ADMIN'"
        ) in result.stdout


# ── c3f7a92e5d18: application_note table + non-destructive backfill ──────────
#
# Owner requirement: no data is lost. Three things are run for real: the
# backfill constant against the real tables, upgrade()/downgrade() against a
# scratch schema (stub parent tables, so the migration's own DDL runs and is
# compared with the model), and the offline --sql rendering.

_NOTES_REVISION = "c3f7a92e5d18"
_NOTES_SCRATCH = "scratch_notes_mig"
_T0 = datetime(2026, 3, 1, 9, 0, tzinfo=timezone.utc)
_MULTILINE = "  line one\n\n   line two  \n"
_HEBREW = "  שיחה טובה, מתאים לתפקיד  "


async def _user(session: AsyncSession, email: str, role: UserRole) -> User:
    user = User(email=email, hashed_password="x", role=role, is_active=True)
    session.add(user)
    await session.flush()
    return user


async def _app_with_notes(
    session: AsyncSession,
    job_id: int,
    n: int,
    notes: str | None,
    status: ApplicationStatus,
    updated_at: datetime,
) -> Application:
    candidate = CandidateProfile(
        full_name=f"c{n}", email=f"c{n}@test.com", phone="050-0000000"
    )
    session.add(candidate)
    await session.flush()
    app = Application(
        job_id=job_id,
        candidate_id=candidate.id,
        status=status,
        admin_notes=notes,
        updated_at=updated_at,
    )
    session.add(app)
    await session.flush()
    return app


async def _seed_notes_scenario(session: AsyncSession, job_id: int, admins: int):
    """Applications covering every blank/odd/audited case; returns them by label."""
    first_admin = await _user(session, "admin-a@test.com", UserRole.ADMIN)
    for i in range(1, admins):
        await _user(session, f"admin-{i}@test.com", UserRole.ADMIN)
    actor = await _user(session, "actor@test.com", UserRole.COMPANY)

    cases = {
        "none": (None, ApplicationStatus.PENDING_ADMIN_REVIEW),
        "empty": ("", ApplicationStatus.PENDING_CONTACT),
        "blank": ("   \n", ApplicationStatus.REJECTED_BY_ADMIN),
        "vee": ("vabcv", ApplicationStatus.APPROVED_BY_ADMIN),
        "multiline": (_MULTILINE, ApplicationStatus.IN_ADMIN_REVIEW),
        "hebrew": (_HEBREW, ApplicationStatus.HIRED),
        "audited": ("audited note", ApplicationStatus.INTERVIEWING),
        "dangling": ("dangling actor", ApplicationStatus.OFFER),
    }
    apps: dict[str, Application] = {}
    for i, (label, (notes, status)) in enumerate(cases.items()):
        apps[label] = await _app_with_notes(
            session, job_id, i, notes, status, _T0 + timedelta(days=i)
        )

    def audit(app: Application, actor_id: int, hours: int) -> AuditLog:
        return AuditLog(
            actor_user_id=actor_id,
            action="application.notes_update",
            target_type="Application",
            target_id=app.id,
            created_at=_T0 + timedelta(days=100, hours=hours),
        )

    session.add_all(
        [
            audit(apps["audited"], first_admin.id, 1),  # older, superseded
            audit(apps["audited"], actor.id, 2),  # latest: wins
            audit(apps["dangling"], 999_999, 3),  # actor no longer exists
            # Other actions / targets must not be picked up.
            AuditLog(
                actor_user_id=actor.id,
                action="application.status_change",
                target_type="Application",
                target_id=apps["none"].id,
                created_at=_T0,
            ),
        ]
    )
    await session.commit()
    return apps, first_admin, actor, cases


async def _legacy_notes(session: AsyncSession) -> dict[int, ApplicationNote]:
    rows = (await session.execute(select(ApplicationNote))).scalars().all()
    return {r.application_id: r for r in rows}


@pytest.mark.asyncio
async def test_notes_backfill_copies_verbatim_with_designed_author_and_time(
    session: AsyncSession, published_job: Job
):
    migration = _load_migration(_NOTES_REVISION)
    apps, admin, actor, cases = await _seed_notes_scenario(
        session, published_job.id, admins=1
    )
    before = {
        label: (a.status, a.admin_notes, a.updated_at) for label, a in apps.items()
    }
    ids = {label: a.id for label, a in apps.items()}
    expected = {label for label, (notes, _) in cases.items() if notes and notes.strip()}

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    notes = await _legacy_notes(session)

    assert {label for label, i in ids.items() if i in notes} == expected
    assert len(notes) == len(expected) == 5
    for label in expected:
        note = notes[ids[label]]
        assert note.body == cases[label][0]  # byte-identical, never trimmed
        assert note.is_legacy is True and note.edited_at is None
    assert notes[ids["vee"]].body == "vabcv"  # the July "btrim" bug ate the v's

    # No audit row: sole ADMIN, application's own updated_at.
    assert notes[ids["vee"]].author_user_id == admin.id
    assert notes[ids["vee"]].created_at == before["vee"][2]
    # Latest audit row's actor and time (the actor exists).
    audited = notes[ids["audited"]]
    assert audited.author_user_id == actor.id
    assert audited.created_at == _T0 + timedelta(days=100, hours=2)
    # Actor id dangles: time from the audit row, author falls back to the admin.
    dangling = notes[ids["dangling"]]
    assert dangling.author_user_id == admin.id
    assert dangling.created_at == _T0 + timedelta(days=100, hours=3)

    # The old column and every status are untouched.
    session.expire_all()
    for label, app_id in ids.items():
        row = await session.get(Application, app_id)
        assert row is not None
        assert (row.status, row.admin_notes, row.updated_at) == before[label]


@pytest.mark.asyncio
async def test_notes_backfill_is_idempotent(session: AsyncSession, published_job: Job):
    migration = _load_migration(_NOTES_REVISION)
    await _seed_notes_scenario(session, published_job.id, admins=1)

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    first = {a: (n.id, n.body) for a, n in (await _legacy_notes(session)).items()}
    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    second = {a: (n.id, n.body) for a, n in (await _legacy_notes(session)).items()}

    assert first == second and len(second) == 5


@pytest.mark.asyncio
async def test_notes_backfill_author_is_null_with_two_admins(
    session: AsyncSession, published_job: Job
):
    migration = _load_migration(_NOTES_REVISION)
    apps, _admin, actor, _cases = await _seed_notes_scenario(
        session, published_job.id, admins=2
    )

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    notes = await _legacy_notes(session)

    assert notes[apps["vee"].id].author_user_id is None  # ambiguous: not guessed
    assert notes[apps["dangling"].id].author_user_id is None
    assert notes[apps["audited"].id].author_user_id == actor.id  # audit still wins


def test_notes_backfill_sql_avoids_known_traps():
    sql = _load_migration(_NOTES_REVISION).BACKFILL_SQL
    assert "btrim" not in sql.lower() and "trim(" not in sql.lower()
    assert "[[:space:]]" not in sql  # sa.text would read :space as a bind param
    assert "~ '\\S'" in sql


async def _scratch_note_state(session: AsyncSession) -> tuple[bool, int]:
    """(table exists in the scratch schema, row count if so)."""
    exists = (
        await session.execute(
            text("SELECT to_regclass('application_note') IS NOT NULL")
        )
    ).scalar_one()
    if not exists:
        return False, 0
    count = (
        await session.execute(text("SELECT count(*) FROM application_note"))
    ).scalar_one()
    return True, count


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("rows", "dropped"),
    [
        ([], True),
        ([(True, False)], True),  # unedited legacy copy: pure copy of the column
        ([(False, False)], False),  # native note: exists only here
        ([(True, True)], False),  # edited legacy note: diverged from the column
        ([(True, False), (False, False)], False),
    ],
    ids=["empty", "legacy-only", "native", "edited-legacy", "mixed"],
)
async def test_notes_downgrade_only_drops_a_table_with_no_unique_data(
    session: AsyncSession, rows, dropped
):
    migration = _load_migration(_NOTES_REVISION)
    await session.execute(text(f"CREATE SCHEMA {_NOTES_SCRATCH}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_NOTES_SCRATCH}"))
        await session.execute(
            text(
                "CREATE TABLE application_note (id serial PRIMARY KEY, body text, "
                "is_legacy boolean NOT NULL, edited_at timestamptz)"
            )
        )
        for i, (is_legacy, edited) in enumerate(rows):
            await session.execute(
                text(
                    "INSERT INTO application_note (body, is_legacy, edited_at) "
                    "VALUES (:b, :l, CASE WHEN :e THEN now() END)"
                ),
                {"b": f"b{i}", "l": is_legacy, "e": edited},
            )

        await session.execute(text(migration.DOWNGRADE_SQL))

        exists, count = await _scratch_note_state(session)
        assert exists is (not dropped)
        if exists:
            assert count == len(rows)  # nothing deleted
        # Running it again (table gone or kept) never raises.
        await session.execute(text(migration.DOWNGRADE_SQL))
    finally:
        await session.rollback()
        await session.execute(text(f"DROP SCHEMA IF EXISTS {_NOTES_SCRATCH} CASCADE"))
        await session.commit()


def _run_migration_fn(sync_conn, fn_name: str) -> None:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = _load_migration(_NOTES_REVISION)
    ctx = MigrationContext.configure(sync_conn)
    with Operations.context(ctx):
        getattr(migration, fn_name)()


@pytest.mark.asyncio
async def test_notes_upgrade_builds_the_model_schema_and_is_idempotent(
    session: AsyncSession,
):
    """upgrade() against stub parents: same table as the model, safe to re-run,
    backfills, and downgrade() then keeps native notes."""
    from sqlalchemy import inspect

    from rs_shared.models.application_notes import ApplicationNote as Model

    await session.execute(text(f"CREATE SCHEMA {_NOTES_SCRATCH}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_NOTES_SCRATCH}"))
        for stub in (
            "CREATE TABLE application (id serial PRIMARY KEY, admin_notes text, "
            "updated_at timestamptz NOT NULL DEFAULT now())",
            'CREATE TABLE "user" (id serial PRIMARY KEY, role text)',
            "CREATE TABLE audit_log (id serial PRIMARY KEY, actor_user_id int, "
            "action text, target_type text, target_id int, "
            "created_at timestamptz NOT NULL DEFAULT now())",
            "INSERT INTO application (admin_notes) VALUES ('keep me'), (' '), (NULL)",
        ):
            await session.execute(text(stub))
        conn = await session.connection()

        await conn.run_sync(_run_migration_fn, "upgrade")
        await conn.run_sync(_run_migration_fn, "upgrade")  # idempotent

        rows = (
            await session.execute(text("SELECT body, is_legacy FROM application_note"))
        ).all()
        assert [tuple(r) for r in rows] == [("keep me", True)]

        def compare(sync_conn):
            insp = inspect(sync_conn)
            cols = {
                c["name"]: c
                for c in insp.get_columns("application_note", _NOTES_SCRATCH)
            }
            model_cols = {c.name: c for c in Model.__table__.columns}
            assert set(cols) == set(model_cols)
            for name, col in model_cols.items():
                assert cols[name]["nullable"] == col.nullable, name
            idx = {
                i["name"]: i
                for i in insp.get_indexes("application_note", _NOTES_SCRATCH)
            }
            model_idx = {i.name: i for i in Model.__table__.indexes}
            assert set(idx) == set(model_idx)
            for name, i in model_idx.items():
                assert idx[name]["column_names"] == [c.name for c in i.columns], name
                assert bool(idx[name]["unique"]) == bool(i.unique), name
            assert (
                "is_legacy"
                in idx["uq_application_note_legacy"]["dialect_options"][
                    "postgresql_where"
                ]
            )
            fks = {
                f["constrained_columns"][0]: f["options"].get("ondelete")
                for f in insp.get_foreign_keys("application_note", _NOTES_SCRATCH)
            }
            assert fks == {"application_id": "CASCADE", "author_user_id": "SET NULL"}

        await conn.run_sync(compare)

        # A native note appears; downgrade must keep the table and all rows.
        await session.execute(
            text(
                "INSERT INTO application_note (application_id, body, created_at) "
                "VALUES (1, 'native', now())"
            )
        )
        await conn.run_sync(_run_migration_fn, "downgrade")
        assert await _scratch_note_state(session) == (True, 2)
        # The retained column is untouched.
        kept = (
            (
                await session.execute(
                    text("SELECT admin_notes FROM application ORDER BY id")
                )
            )
            .scalars()
            .all()
        )
        assert list(kept) == ["keep me", " ", None]
    finally:
        await session.rollback()
        await session.execute(text(f"DROP SCHEMA IF EXISTS {_NOTES_SCRATCH} CASCADE"))
        await session.commit()


def test_application_notes_render_offline():
    """``upgrade --sql`` prints the table, the backfill and the guarded downgrade."""
    root = Path(__file__).resolve().parents[1]

    def render(*args: str) -> str:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", *args, "--sql"],
            cwd=root,
            capture_output=True,
            text=True,
            check=False,
        )
        assert result.returncode == 0, result.stderr
        return result.stdout

    up = render("upgrade", f"{_STAGES_REVISION}:{_NOTES_REVISION}")
    assert "CREATE TABLE IF NOT EXISTS application_note" in up
    assert "INSERT INTO application_note" in up
    assert "ON CONFLICT (application_id) WHERE is_legacy DO NOTHING" in up
    assert "DROP TABLE" not in up and "admin_notes" in up
    assert "ALTER TABLE application " not in up  # the old column is not touched

    down = render("downgrade", f"{_NOTES_REVISION}:{_STAGES_REVISION}")
    assert "DO $$" in down and "RAISE WARNING" in down


# ---------------------------------------------------------------------------
# Job.published_at (a14dfbfa70c9): trigger parity and the backfill
# ---------------------------------------------------------------------------

_PUBLISHED_AT_REVISION = "a14dfbfa70c9"
_P0 = datetime(2026, 6, 1, 9, 0, tzinfo=timezone.utc)


def test_published_at_trigger_ddl_matches_the_migration_that_installs_it():
    """Same contract as the closed_at check above, for the second trigger."""
    from rs_shared.models import jobs as model

    migration = _newest_migration_defining(
        "PUBLISHED_AT_FUNCTION_SQL", "PUBLISHED_AT_TRIGGER_SQL"
    )

    assert _sql_equal(
        migration.PUBLISHED_AT_FUNCTION_SQL, model.PUBLISHED_AT_FUNCTION_SQL
    )
    assert _sql_equal(
        migration.PUBLISHED_AT_TRIGGER_SQL, model.PUBLISHED_AT_TRIGGER_SQL
    )


async def _pre_migration_job(
    session: AsyncSession,
    make_job: Callable[..., Job],
    company_id: int,
    label: str,
    status: JobStatus = JobStatus.PUBLISHED,
) -> Job:
    """A job as the migration finds it: no published_at, old timestamps.

    The trigger stamps the insert, so the value is cleared afterwards with a
    write that leaves the status alone (which the trigger ignores).
    """
    job = make_job(
        company_id,
        status,
        title=label,
        created_at=_P0,
        updated_at=_P0 + timedelta(days=50),
    )
    session.add(job)
    await session.flush()
    await session.execute(
        text("UPDATE job SET published_at = NULL WHERE id = :id"), {"id": job.id}
    )
    return job


def _job_audit(job: Job, action: str, detail: str | None, days: int) -> AuditLog:
    assert job.id is not None
    return AuditLog(
        actor_user_id=1,
        action=action,
        target_type="job",
        target_id=job.id,
        detail=detail,
        created_at=_P0 + timedelta(days=days),
    )


async def _seed_published_at_scenario(
    session: AsyncSession, make_job: Callable[..., Job], company_id: int
) -> dict[str, Job]:
    jobs: dict[str, Job] = {}
    for label in ("reopened", "created", "unaudited", "preset"):
        jobs[label] = await _pre_migration_job(session, make_job, company_id, label)
    jobs["closed"] = await _pre_migration_job(
        session, make_job, company_id, "closed", JobStatus.CLOSED
    )
    await session.execute(
        text("UPDATE job SET published_at = :at WHERE id = :id"),
        {"at": _P0 + timedelta(days=7), "id": jobs["preset"].id},
    )
    session.add_all(
        [
            # Approved, then closed and reopened by an admin edit: the newest
            # status change is the reopen.
            _job_audit(jobs["reopened"], "job_approved", "title", 3),
            _job_audit(jobs["reopened"], "job.update", "fields=status", 20),
            _job_audit(
                jobs["reopened"], "job.update", "fields=description,status,title", 30
            ),
            # Later edits that leave the status alone do not count.
            _job_audit(jobs["reopened"], "job.update", "fields=salary_max,title", 40),
            # Admin-created as published; an edit without status after it.
            _job_audit(
                jobs["created"], "job.create", "source=admin,status=PUBLISHED", 5
            ),
            _job_audit(jobs["created"], "job.update", "fields=title", 9),
            # Nothing that says it went live: a company create (no detail), an
            # admin create in another status, a row about another target type.
            _job_audit(jobs["unaudited"], "job.create", None, 1),
            _job_audit(
                jobs["unaudited"], "job.create", "source=admin,status=CLOSED", 2
            ),
            _job_audit(jobs["closed"], "job_approved", "title", 4),
        ]
    )
    assert jobs["unaudited"].id is not None
    session.add(
        AuditLog(
            actor_user_id=1,
            action="job_approved",
            target_type="user",
            target_id=jobs["unaudited"].id,
            created_at=_P0 + timedelta(days=45),
        )
    )
    await session.commit()
    return jobs


async def _published_and_updated(session: AsyncSession) -> dict[str, tuple]:
    rows = await session.execute(
        text("SELECT title, published_at, updated_at FROM job")
    )
    return {title: (published, updated) for title, published, updated in rows.all()}


@pytest.mark.asyncio
async def test_published_at_backfill_uses_the_best_signal(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    migration = _load_migration(_PUBLISHED_AT_REVISION)
    assert company_with_user.id is not None
    await _seed_published_at_scenario(session, make_job, company_with_user.id)
    before = await _published_and_updated(session)

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    after = await _published_and_updated(session)

    published = {title: values[0] for title, values in after.items()}
    assert published["reopened"] == _P0 + timedelta(days=30)  # newest status change
    assert published["created"] == _P0 + timedelta(days=5)  # admin create, live
    assert published["unaudited"] == _P0 + timedelta(days=50)  # updated_at
    assert published["closed"] is None  # not published: left as the trigger would
    assert published["preset"] == _P0 + timedelta(days=7)  # never overwritten
    # Plain SQL that only sets published_at: updated_at is untouched.
    assert {t: v[1] for t, v in after.items()} == {t: v[1] for t, v in before.items()}


@pytest.mark.asyncio
async def test_published_at_backfill_is_idempotent(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    migration = _load_migration(_PUBLISHED_AT_REVISION)
    assert company_with_user.id is not None
    await _seed_published_at_scenario(session, make_job, company_with_user.id)

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    first = await _published_and_updated(session)
    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()

    assert await _published_and_updated(session) == first


def test_published_at_migration_renders_offline():
    """The repo's review step is ``alembic upgrade --sql``: it must render."""
    root = Path(__file__).resolve().parents[1]
    migration = _load_migration(_PUBLISHED_AT_REVISION)
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "alembic",
            "upgrade",
            "--sql",
            f"{migration.down_revision}:{_PUBLISHED_AT_REVISION}",
        ],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    # The lock timeout comes first, so the ALTER can't queue behind a long
    # transaction and block job reads.
    assert result.stdout.index("SET LOCAL lock_timeout") < result.stdout.index(
        "ALTER TABLE job ADD COLUMN"
    )
    assert "ADD COLUMN published_at TIMESTAMP WITH TIME ZONE" in result.stdout
    assert "CREATE TRIGGER job_published_at_stamp" in result.stdout


# ── a6d2f0c94e17: email_suppression table ─────────────────────────────────────
#
# The list is the only record of which addresses SES told us to stop emailing,
# so downgrade must never drop a table that holds a row.

_SUPPRESSION_REVISION = "a6d2f0c94e17"
_SUPPRESSION_SCRATCH = "scratch_suppression_mig"


def _run_suppression_migration(sync_conn, fn_name: str) -> None:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = _load_migration(_SUPPRESSION_REVISION)
    ctx = MigrationContext.configure(sync_conn)
    with Operations.context(ctx):
        getattr(migration, fn_name)()


async def _suppression_table_rows(session: AsyncSession) -> int | None:
    """Row count of the scratch table, or None when it does not exist."""
    exists = (
        await session.execute(
            text("SELECT to_regclass('email_suppression') IS NOT NULL")
        )
    ).scalar_one()
    if not exists:
        return None
    return (
        await session.execute(text("SELECT count(*) FROM email_suppression"))
    ).scalar_one()


@pytest.mark.asyncio
async def test_suppression_upgrade_matches_model_and_downgrade_keeps_rows(
    session: AsyncSession,
):
    from sqlalchemy import inspect

    from rs_shared.models.email_suppression import EmailSuppression as Model

    await session.execute(text(f"CREATE SCHEMA {_SUPPRESSION_SCRATCH}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_SUPPRESSION_SCRATCH}"))
        conn = await session.connection()

        await conn.run_sync(_run_suppression_migration, "upgrade")
        await conn.run_sync(_run_suppression_migration, "upgrade")  # idempotent

        def compare(sync_conn):
            insp = inspect(sync_conn)
            cols = {
                c["name"]: c
                for c in insp.get_columns("email_suppression", _SUPPRESSION_SCRATCH)
            }
            model_cols = {c.name: c for c in Model.__table__.columns}
            assert set(cols) == set(model_cols)
            for name, col in model_cols.items():
                assert cols[name]["nullable"] == col.nullable, name
            uniques = insp.get_unique_constraints(
                "email_suppression", _SUPPRESSION_SCRATCH
            )
            assert [(u["name"], u["column_names"]) for u in uniques] == [
                ("email_suppression_email_key", ["email"])
            ]

        await conn.run_sync(compare)

        # Empty: downgrade drops it, and re-running is a no-op.
        await conn.run_sync(_run_suppression_migration, "downgrade")
        assert await _suppression_table_rows(session) is None
        await conn.run_sync(_run_suppression_migration, "downgrade")

        # Holding an address: downgrade warns and keeps every row.
        await conn.run_sync(_run_suppression_migration, "upgrade")
        await session.execute(
            text(
                "INSERT INTO email_suppression (email, reason, created_at) "
                "VALUES ('gone@example.com', 'BOUNCE', now())"
            )
        )
        await conn.run_sync(_run_suppression_migration, "downgrade")
        assert await _suppression_table_rows(session) == 1
    finally:
        await session.rollback()
        await session.execute(
            text(f"DROP SCHEMA IF EXISTS {_SUPPRESSION_SCRATCH} CASCADE")
        )
        await session.commit()


def test_email_suppression_renders_offline():
    """``upgrade --sql`` prints the table; the downgrade is the guarded block."""
    root = Path(__file__).resolve().parents[1]

    def render(*args: str) -> str:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", *args, "--sql"],
            cwd=root,
            capture_output=True,
            text=True,
            check=False,
        )
        assert result.returncode == 0, result.stderr
        return result.stdout

    up = render("upgrade", f"{_PUBLISHED_AT_REVISION}:{_SUPPRESSION_REVISION}")
    assert "CREATE TABLE IF NOT EXISTS email_suppression" in up
    assert "CONSTRAINT email_suppression_email_key UNIQUE (email)" in up
    assert "ALTER TABLE" not in up and "DROP" not in up

    down = render("downgrade", f"{_SUPPRESSION_REVISION}:{_PUBLISHED_AT_REVISION}")
    assert "DO $$" in down and "RAISE WARNING" in down


# Application.decline_emailed_at (5127c2188b13): the backfill
# ---------------------------------------------------------------------------

_DECLINE_EMAILED_REVISION = "5127c2188b13"
_DECLINE_PARENT_REVISION = "181d577a29ac"  # the admin-profile table (#1301)
_D0 = datetime(2026, 5, 20, 9, 0, tzinfo=timezone.utc)


def _status_audit(app: Application, detail: str, days: int) -> AuditLog:
    assert app.id is not None
    return AuditLog(
        actor_user_id=1,
        action="application.status_change",
        target_type="Application",
        target_id=app.id,
        detail=detail,
        created_at=_D0 + timedelta(days=days),
    )


async def _seed_decline_scenario(
    session: AsyncSession, job_id: int
) -> dict[str, Application]:
    cases = {
        # Declined, reopened, declined again: the newest decline wins.
        "redeclined_reopened": ApplicationStatus.PENDING_ADMIN_REVIEW,
        # Declined before the status split ("REJECTED"), reopened since.
        "legacy_reopened": ApplicationStatus.PENDING_CONTACT,
        # Declined without the email, then nothing else.
        "skipped": ApplicationStatus.REJECTED_BY_ADMIN,
        # Declined before the audit log existed: updated_at.
        "unaudited": ApplicationStatus.REJECTED_BY_ADMIN,
        # The company's decline is not RS's email.
        "company": ApplicationStatus.REJECTED_BY_COMPANY,
        "never": ApplicationStatus.IN_ADMIN_REVIEW,
        "preset": ApplicationStatus.REJECTED_BY_ADMIN,
    }
    apps: dict[str, Application] = {}
    for i, (label, status) in enumerate(cases.items()):
        apps[label] = await _app_with_notes(
            session, job_id, 100 + i, None, status, _D0 + timedelta(days=60 + i)
        )
    await session.execute(
        text("UPDATE application SET decline_emailed_at = :at WHERE id = :id"),
        {"at": _D0 + timedelta(days=1), "id": apps["preset"].id},
    )
    session.add_all(
        [
            _status_audit(
                apps["redeclined_reopened"],
                "PENDING_ADMIN_REVIEW->REJECTED_BY_ADMIN",
                3,
            ),
            _status_audit(
                apps["redeclined_reopened"],
                "REJECTED_BY_ADMIN->PENDING_ADMIN_REVIEW",
                4,
            ),
            _status_audit(
                apps["redeclined_reopened"],
                "PENDING_ADMIN_REVIEW->REJECTED_BY_ADMIN",
                10,
            ),
            _status_audit(
                apps["redeclined_reopened"],
                "REJECTED_BY_ADMIN->PENDING_ADMIN_REVIEW",
                11,
            ),
            _status_audit(apps["legacy_reopened"], "NEW->REJECTED", 2),
            _status_audit(apps["legacy_reopened"], "REJECTED->PENDING_CONTACT", 5),
            _status_audit(
                apps["skipped"], "PENDING_CONTACT->REJECTED_BY_ADMIN (no email)", 6
            ),
            _status_audit(apps["company"], "APPROVED_BY_ADMIN->REJECTED_BY_COMPANY", 7),
            _status_audit(apps["never"], "PENDING_CONTACT->IN_ADMIN_REVIEW", 8),
            _status_audit(apps["preset"], "PENDING_CONTACT->REJECTED_BY_ADMIN", 9),
        ]
    )
    await session.commit()
    return apps


async def _decline_stamps(session: AsyncSession) -> dict[int, tuple]:
    rows = await session.execute(
        text("SELECT id, decline_emailed_at, updated_at FROM application")
    )
    return {i: (stamp, updated) for i, stamp, updated in rows.all()}


@pytest.mark.asyncio
async def test_decline_emailed_backfill_uses_the_best_signal(
    session: AsyncSession, published_job: Job
):
    migration = _load_migration(_DECLINE_EMAILED_REVISION)
    apps = await _seed_decline_scenario(session, published_job.id)
    ids = {label: a.id for label, a in apps.items()}
    before = await _decline_stamps(session)

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    after = await _decline_stamps(session)

    stamp = {label: after[i][0] for label, i in ids.items()}
    assert stamp["redeclined_reopened"] == _D0 + timedelta(days=10)
    assert stamp["legacy_reopened"] == _D0 + timedelta(days=2)
    # The "(no email)" row itself never counts; the application is still
    # declined, so the updated_at fallback applies. Before this release such a
    # row came only from undoing a reopen, after an emailed first decline.
    assert stamp["skipped"] == before[ids["skipped"]][1]
    assert stamp["unaudited"] == before[ids["unaudited"]][1]
    assert stamp["company"] is None
    assert stamp["never"] is None
    assert stamp["preset"] == _D0 + timedelta(days=1)  # never overwritten
    # Plain SQL that only sets the new column: updated_at is untouched.
    assert {i: v[1] for i, v in after.items()} == {i: v[1] for i, v in before.items()}


@pytest.mark.asyncio
async def test_decline_emailed_backfill_is_idempotent(
    session: AsyncSession, published_job: Job
):
    migration = _load_migration(_DECLINE_EMAILED_REVISION)
    await _seed_decline_scenario(session, published_job.id)

    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()
    first = await _decline_stamps(session)
    await session.execute(text(migration.BACKFILL_SQL))
    await session.commit()

    assert await _decline_stamps(session) == first


def test_decline_emailed_renders_offline():
    """``upgrade --sql`` prints the column, the lock timeout and the backfill."""
    root = Path(__file__).resolve().parents[1]
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "alembic",
            "upgrade",
            f"{_DECLINE_PARENT_REVISION}:{_DECLINE_EMAILED_REVISION}",
            "--sql",
        ],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    assert "SET LOCAL lock_timeout = '5s'" in result.stdout
    assert "ADD COLUMN decline_emailed_at TIMESTAMP WITH TIME ZONE" in result.stdout
    assert "UPDATE application" in result.stdout


# ── 48a1f1562519: the seven columns prod holds naive become timestamptz ───────
#
# Prod's naive values are UTC; the conversion must keep every instant whatever
# the session's TimeZone, touch only listed columns that are naive, and be a
# no-op where the chain (or create_all) already made them timestamptz.

_TSTZ_REVISION = "48a1f1562519"
_TSTZ_SCRATCH = "scratch_tstz_mig"
_NAIVE = "2026-05-01 10:00:00"
_NAIVE_INSTANT = datetime(2026, 5, 1, 10, 0, tzinfo=timezone.utc)


def _run_tstz_migration(sync_conn, fn_name: str) -> None:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = _load_migration(_TSTZ_REVISION)
    ctx = MigrationContext.configure(sync_conn)
    with Operations.context(ctx):
        getattr(migration, fn_name)()


async def _column_types(session: AsyncSession) -> dict[str, str]:
    rows = await session.execute(
        text(
            "SELECT table_name || '.' || column_name, data_type "
            "FROM information_schema.columns "
            "WHERE table_schema = :s AND data_type LIKE 'timestamp%'"
        ),
        {"s": _TSTZ_SCRATCH},
    )
    return {name: kind for name, kind in rows.all()}


@pytest.mark.asyncio
async def test_tstz_upgrade_converts_only_naive_listed_columns_as_utc(
    session: AsyncSession,
):
    naive, aware = "timestamp without time zone", "timestamp with time zone"
    await session.execute(text(f"CREATE SCHEMA {_TSTZ_SCRATCH}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_TSTZ_SCRATCH}"))
        # A non-UTC session: the stored instants must not move with it.
        await session.execute(text("SET LOCAL TimeZone = 'Asia/Jerusalem'"))
        for stub in (
            # Prod's shape: the listed columns naive. `other_at` is naive but
            # not listed, and must stay as it is.
            "CREATE TABLE application (id serial PRIMARY KEY, "
            "created_at timestamp NOT NULL, updated_at timestamp NOT NULL, "
            "other_at timestamp)",
            "CREATE INDEX ix_app_created ON application (created_at)",
            "CREATE TABLE candidateprofile (id serial PRIMARY KEY, "
            "created_at timestamp NOT NULL)",
            # Already timestamptz (as on a chain-built database): untouched.
            "CREATE TABLE companyprofile (id serial PRIMARY KEY, "
            "created_at timestamptz NOT NULL)",
            "CREATE TABLE job (id serial PRIMARY KEY, "
            "created_at timestamp NOT NULL, updated_at timestamptz NOT NULL)",
            'CREATE TABLE "user" (id serial PRIMARY KEY, '
            "created_at timestamp NOT NULL)",
            f"INSERT INTO application (created_at, updated_at, other_at) "
            f"VALUES ('{_NAIVE}', '{_NAIVE}', '{_NAIVE}')",
            f"INSERT INTO candidateprofile (created_at) VALUES ('{_NAIVE}')",
            f"INSERT INTO companyprofile (created_at) VALUES ('{_NAIVE}+00')",
            f"INSERT INTO job (created_at, updated_at) "
            f"VALUES ('{_NAIVE}', '{_NAIVE}+00')",
            f"INSERT INTO \"user\" (created_at) VALUES ('{_NAIVE}')",
        ):
            await session.execute(text(stub))
        conn = await session.connection()

        await conn.run_sync(_run_tstz_migration, "upgrade")
        await conn.run_sync(_run_tstz_migration, "upgrade")  # a no-op now

        assert await _column_types(session) == {
            "application.created_at": aware,
            "application.updated_at": aware,
            "application.other_at": naive,
            "candidateprofile.created_at": aware,
            "companyprofile.created_at": aware,
            "job.created_at": aware,
            "job.updated_at": aware,
            "user.created_at": aware,
        }
        for column in (
            "application.created_at",
            "application.updated_at",
            "candidateprofile.created_at",
            "companyprofile.created_at",
            "job.created_at",
            "job.updated_at",
            '"user".created_at',
        ):
            table, col = column.rsplit(".", 1)
            value = (
                await session.execute(text(f"SELECT {col} FROM {table}"))
            ).scalar_one()
            assert value == _NAIVE_INSTANT, column
        # The index came through the rewrite.
        indexes = (
            await session.execute(
                text(
                    "SELECT indexname FROM pg_indexes "
                    "WHERE schemaname = :s AND tablename = 'application'"
                ),
                {"s": _TSTZ_SCRATCH},
            )
        ).scalars()
        assert "ix_app_created" in set(indexes)

        # Downgrade warns and keeps the columns as they are.
        await conn.run_sync(_run_tstz_migration, "downgrade")
        assert (await _column_types(session))["job.created_at"] == aware
    finally:
        await session.rollback()
        await session.execute(text(f"DROP SCHEMA IF EXISTS {_TSTZ_SCRATCH} CASCADE"))
        await session.commit()


@pytest.mark.asyncio
async def test_tstz_upgrade_is_a_no_op_on_the_model_schema(session: AsyncSession):
    """The test database is built by create_all: every column is already aware."""
    before = await session.execute(
        text(
            "SELECT table_name, column_name, data_type "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND data_type LIKE 'timestamp%' "
            "ORDER BY 1, 2"
        )
    )
    snapshot = before.all()
    assert snapshot and all(r[2] == "timestamp with time zone" for r in snapshot)
    conn = await session.connection()
    await conn.run_sync(_run_tstz_migration, "upgrade")
    after = await session.execute(
        text(
            "SELECT table_name, column_name, data_type "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND data_type LIKE 'timestamp%' "
            "ORDER BY 1, 2"
        )
    )
    assert after.all() == snapshot
    await session.rollback()


def test_tstz_migration_renders_offline():
    """``upgrade --sql`` prints the guarded conversion after the lock timeout."""
    root = Path(__file__).resolve().parents[1]
    migration = _load_migration(_TSTZ_REVISION)
    result = subprocess.run(
        [
            sys.executable,
            "-m",
            "alembic",
            "upgrade",
            "--sql",
            f"{migration.down_revision}:{_TSTZ_REVISION}",
        ],
        cwd=root,
        capture_output=True,
        text=True,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    up = result.stdout
    assert up.index("SET LOCAL lock_timeout = '5s'") < up.index("DO $$")
    assert "AT TIME ZONE ''UTC''" in up
    assert "data_type = 'timestamp without time zone'" in up


def test_tstz_downgrade_warns_and_does_not_raise(caplog):
    migration = _load_migration(_TSTZ_REVISION)
    with caplog.at_level("WARNING", logger="alembic.runtime.migration"):
        migration.downgrade()
    assert "no-op" in caplog.text


# ── 07b18628a384: retained_document table ─────────────────────────────────────
# The CI drift check compares the whole chain with the models; this pins the
# new table's shape, its idempotent upgrade and its row-keeping downgrade.

_RETAINED_REVISION = "07b18628a384"
_RETAINED_SCRATCH = "scratch_retained_mig"


def _run_retained_migration(sync_conn, fn_name: str) -> None:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = _load_migration(_RETAINED_REVISION)
    ctx = MigrationContext.configure(sync_conn)
    with Operations.context(ctx):
        getattr(migration, fn_name)()


async def _retained_table_rows(session: AsyncSession) -> int | None:
    """Row count of the scratch table, or None when it does not exist."""
    exists = (
        await session.execute(
            text("SELECT to_regclass('retained_document') IS NOT NULL")
        )
    ).scalar_one()
    if not exists:
        return None
    return (
        await session.execute(text("SELECT count(*) FROM retained_document"))
    ).scalar_one()


@pytest.mark.asyncio
async def test_retained_document_upgrade_matches_model_and_downgrade_keeps_rows(
    session: AsyncSession,
):
    from sqlalchemy import inspect

    from rs_shared.models.retained_document import RetainedDocument as Model

    await session.execute(text(f"CREATE SCHEMA {_RETAINED_SCRATCH}"))
    try:
        await session.execute(text(f"SET LOCAL search_path TO {_RETAINED_SCRATCH}"))
        conn = await session.connection()

        await conn.run_sync(_run_retained_migration, "upgrade")
        await conn.run_sync(_run_retained_migration, "upgrade")  # idempotent

        def compare(sync_conn):
            insp = inspect(sync_conn)
            cols = {
                c["name"]: c
                for c in insp.get_columns("retained_document", _RETAINED_SCRATCH)
            }
            model_cols = {c.name: c for c in Model.__table__.columns}
            assert set(cols) == set(model_cols)
            for name, col in model_cols.items():
                assert cols[name]["nullable"] == col.nullable, name
                length = getattr(col.type, "length", None)
                assert getattr(cols[name]["type"], "length", None) == length, name
            uniques = insp.get_unique_constraints(
                "retained_document", _RETAINED_SCRATCH
            )
            assert [(u["name"], u["column_names"]) for u in uniques] == [
                ("retained_document_storage_key_key", ["storage_key"])
            ]
            indexes = {
                i["name"]: i["column_names"]
                for i in insp.get_indexes("retained_document", _RETAINED_SCRATCH)
                if not i.get("duplicates_constraint")  # the unique key's own index
            }
            assert indexes == {
                index.name: [c.name for c in index.columns]
                for index in Model.__table__.indexes
            }

        await conn.run_sync(compare)

        # Empty: downgrade drops it, and re-running is a no-op.
        await conn.run_sync(_run_retained_migration, "downgrade")
        assert await _retained_table_rows(session) is None
        await conn.run_sync(_run_retained_migration, "downgrade")

        # Holding a retained contract: downgrade warns and keeps every row.
        await conn.run_sync(_run_retained_migration, "upgrade")
        await session.execute(
            text(
                "INSERT INTO retained_document (kind, storage_key, "
                "deleted_company_id, company_name, retain_until, created_at) "
                "VALUES ('CONTRACT_PDF', 'retained/contracts/x.pdf', 1, 'Co', "
                "now() + interval '7 years', now())"
            )
        )
        await conn.run_sync(_run_retained_migration, "downgrade")
        assert await _retained_table_rows(session) == 1
    finally:
        await session.rollback()
        await session.execute(
            text(f"DROP SCHEMA IF EXISTS {_RETAINED_SCRATCH} CASCADE")
        )
        await session.commit()


def test_retained_document_renders_offline():
    """``upgrade --sql`` prints the table and indexes; nothing existing changes."""
    root = Path(__file__).resolve().parents[1]

    def render(*args: str) -> str:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", *args, "--sql"],
            cwd=root,
            capture_output=True,
            text=True,
            check=False,
        )
        assert result.returncode == 0, result.stderr
        return result.stdout

    up = render("upgrade", f"{_DECLINE_EMAILED_REVISION}:{_RETAINED_REVISION}")
    assert "CREATE TABLE IF NOT EXISTS retained_document" in up
    assert "CONSTRAINT retained_document_storage_key_key UNIQUE (storage_key)" in up
    assert "CREATE INDEX IF NOT EXISTS ix_retained_document_retain_until" in up
    assert "ALTER TABLE" not in up and "DROP" not in up

    down = render("downgrade", f"{_RETAINED_REVISION}:{_DECLINE_EMAILED_REVISION}")
    assert "DO $$" in down and "RAISE WARNING" in down
