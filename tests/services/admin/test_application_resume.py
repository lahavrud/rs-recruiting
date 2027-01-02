"""Unit tests for the admin's CV replace on an application."""

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, AuditLog, CandidateProfile, Job
from rs_shared.services.admin.application_resume import replace_application_resume
from rs_shared.services.exceptions import (
    ApplicationNotEditableError,
    ApplicationNotFoundError,
)
from tests.conftest import assert_profile_lock_first, hold_profile_lock, recorded_sql

_PDF = b"%PDF-1.4" + b"\x00" * 50
OLD = "resumes/old.pdf"
NEW = "resumes/new.pdf"


def _storage() -> MagicMock:
    storage = MagicMock()
    storage.upload_file = AsyncMock(return_value=NEW)
    storage.delete_file = AsyncMock(return_value=True)
    return storage


async def _seed(
    session: AsyncSession,
    job: Job,
    *,
    profile_path: str | None = OLD,
    app_path: str | None = OLD,
    status: ApplicationStatus = ApplicationStatus.PENDING_ADMIN_REVIEW,
    email: str = "cv@test.com",
) -> Application:
    profile = CandidateProfile(
        full_name="Dana Cv",
        email=email,
        resume_path=profile_path,
        parsed_text="old text",
        resume_summary="old summary",
    )
    session.add(profile)
    await session.flush()
    app = Application(
        job_id=job.id,  # pyright: ignore[reportArgumentType]
        candidate_id=profile.id,  # pyright: ignore[reportArgumentType]
        status=status,
        resume_path=app_path,
    )
    session.add(app)
    await session.commit()
    return app


async def _replace(session: AsyncSession, app_id: int, storage: MagicMock):
    with patch(
        "rs_shared.core.tasks.enqueue_match_candidate_task", new_callable=AsyncMock
    ) as enqueue:
        async with transactional(session):
            result = await replace_application_resume(
                app_id, _PDF, "fixed.pdf", storage, session, actor_user_id=None
            )
    return result, enqueue


@pytest.mark.asyncio
async def test_replaces_snapshot_and_the_profile_sharing_the_file(
    session: AsyncSession, published_job: Job
):
    """A first application shares one file with the profile: both move to the
    new file, the old CV's text and summary are cleared and the new one is
    queued, and the old file is deleted once nothing points at it."""
    app = await _seed(session, published_job)
    storage = _storage()

    result, enqueue = await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]

    assert result.resume_path == NEW
    assert result.candidate.resume_path == NEW
    profile = await session.get(CandidateProfile, result.candidate_id)
    assert profile is not None
    await session.refresh(profile)
    assert profile.parsed_text is None
    assert profile.resume_summary is None
    enqueue.assert_awaited_once_with(result.candidate_id)
    storage.delete_file.assert_awaited_once_with(OLD)
    actions = (
        await session.execute(select(AuditLog.action).order_by(AuditLog.id))
    ).scalars()
    assert list(actions)[-2:] == [
        "application.resume_replace",
        "candidate.resume_replace",
    ]


@pytest.mark.asyncio
async def test_leaves_a_profile_holding_a_different_cv(
    session: AsyncSession, published_job: Job
):
    """The profile already has a newer, different CV: only this application's
    snapshot changes, nothing is re-queued, and the old snapshot file goes."""
    app = await _seed(session, published_job, profile_path="resumes/newer.pdf")
    storage = _storage()

    result, enqueue = await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]

    assert result.resume_path == NEW
    assert result.candidate.resume_path == "resumes/newer.pdf"
    profile = await session.get(CandidateProfile, result.candidate_id)
    assert profile is not None
    await session.refresh(profile)
    assert profile.resume_summary == "old summary"
    enqueue.assert_not_awaited()
    storage.delete_file.assert_awaited_once_with(OLD)


@pytest.mark.asyncio
async def test_keeps_an_old_file_another_application_still_uses(
    session: AsyncSession, published_job: Job, make_job, company_with_user
):
    """A logged-in candidate's later application reuses the profile file as
    its snapshot: replacing it on one application must not delete it."""
    app = await _seed(session, published_job, profile_path="resumes/newer.pdf")
    other_job = make_job(company_with_user.id, title="Other")
    session.add(other_job)
    await session.flush()
    session.add(
        Application(
            job_id=other_job.id,
            candidate_id=app.candidate_id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
            resume_path=OLD,
        )
    )
    await session.commit()
    storage = _storage()

    await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]

    storage.delete_file.assert_not_awaited()


@pytest.mark.asyncio
async def test_gives_a_profile_without_a_cv_the_new_one(
    session: AsyncSession, published_job: Job
):
    app = await _seed(session, published_job, profile_path=None, app_path=None)
    storage = _storage()

    result, enqueue = await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]

    assert result.resume_path == NEW
    assert result.candidate.resume_path == NEW
    enqueue.assert_awaited_once()
    storage.delete_file.assert_not_awaited()


@pytest.mark.asyncio
async def test_rejects_a_file_that_is_not_what_it_claims(
    session: AsyncSession, published_job: Job
):
    """Same validation as a candidate upload: the bytes must match the type."""
    app = await _seed(session, published_job)
    app_id = app.id
    assert app_id is not None
    storage = _storage()
    with pytest.raises(ValueError):
        async with transactional(session):
            await replace_application_resume(
                app_id,
                b"not a pdf at all",
                "fixed.pdf",
                storage,
                session,
            )
    storage.upload_file.assert_not_awaited()
    refreshed = await session.get(Application, app_id)
    assert refreshed is not None
    await session.refresh(refreshed)
    assert refreshed.resume_path == OLD


@pytest.mark.asyncio
async def test_refuses_a_withdrawn_application(
    session: AsyncSession, published_job: Job
):
    app = await _seed(session, published_job, status=ApplicationStatus.WITHDRAWN)
    with pytest.raises(ApplicationNotEditableError):
        await _replace(session, app.id, _storage())  # pyright: ignore[reportArgumentType]


@pytest.mark.asyncio
async def test_refuses_a_deleted_candidate(session: AsyncSession, published_job: Job):
    app = await _seed(session, published_job)
    profile = await session.get(CandidateProfile, app.candidate_id)
    assert profile is not None
    profile.deleted_at = datetime.now(timezone.utc)
    await session.commit()
    storage = _storage()
    with pytest.raises(ApplicationNotEditableError):
        await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]
    storage.upload_file.assert_not_called()


@pytest.mark.asyncio
async def test_locks_the_profile_before_the_application(
    session: AsyncSession, published_job: Job
):
    """Profile first (``lock_candidate_profile``), so an apply in flight can't
    point a new application at the file this replace releases."""
    app = await _seed(session, published_job)
    with recorded_sql() as statements:
        await _replace(session, app.id, _storage())  # pyright: ignore[reportArgumentType]
    assert_profile_lock_first(statements)


@pytest.mark.asyncio
async def test_waits_for_a_held_profile_lock(session: AsyncSession, published_job: Job):
    """While another transaction holds the candidate's profile (an apply in
    flight), the replace waits instead of releasing the file under it."""
    app = await _seed(session, published_job)
    async with hold_profile_lock(app.candidate_id):
        await session.execute(text("SET LOCAL lock_timeout = '300ms'"))
        with pytest.raises(DBAPIError, match="lock"):
            await _replace(session, app.id, _storage())  # pyright: ignore[reportArgumentType]


@pytest.mark.asyncio
async def test_the_candidates_filename_is_cleaned(
    session: AsyncSession, published_job: Job
):
    """The admin uploads a file the candidate sent: its name, bidi override
    included, is still the candidate's, so both labels are cleaned."""
    app = await _seed(session, published_job)
    with patch(
        "rs_shared.core.tasks.enqueue_match_candidate_task", new_callable=AsyncMock
    ):
        async with transactional(session):
            await replace_application_resume(
                app.id,  # pyright: ignore[reportArgumentType]
                _PDF,
                "dana\u202efdp.pdf",
                _storage(),
                session,
            )
    refreshed = await session.get(Application, app.id)
    profile = await session.get(CandidateProfile, app.candidate_id)
    assert refreshed is not None and profile is not None
    await session.refresh(refreshed)
    await session.refresh(profile)
    assert refreshed.resume_filename == "danafdp.pdf"
    assert profile.resume_filename == "danafdp.pdf"


@pytest.mark.asyncio
async def test_missing_application(session: AsyncSession, test_db):
    with pytest.raises(ApplicationNotFoundError):
        await _replace(session, 999_999, _storage())


def _cv_files(root) -> list[str]:
    return sorted(p.name for p in (root / "resumes").iterdir())


@pytest.mark.asyncio
async def test_a_refused_replace_stores_no_file(
    session: AsyncSession, published_job: Job, tmp_path
):
    """The withdrawn check runs before the upload."""
    from rs_shared.core.services.storage_local import LocalStorageProvider

    app = await _seed(session, published_job, status=ApplicationStatus.WITHDRAWN)
    storage = LocalStorageProvider(storage_path=str(tmp_path))

    with pytest.raises(ApplicationNotEditableError):
        await _replace(session, app.id, storage)  # pyright: ignore[reportArgumentType]

    assert _cv_files(tmp_path) == []


@pytest.mark.asyncio
async def test_a_replace_failing_after_the_upload_removes_the_new_file(
    session: AsyncSession, published_job: Job, tmp_path
):
    """The replace rolls back, so no row points at the uploaded file: it goes."""
    from rs_shared.core.services.storage_local import LocalStorageProvider

    app = await _seed(session, published_job)
    app_id = app.id
    storage = LocalStorageProvider(storage_path=str(tmp_path))

    with (
        patch(
            "rs_shared.services.admin.application_resume.record_audit_event",
            AsyncMock(side_effect=RuntimeError("audit down")),
        ),
        pytest.raises(RuntimeError, match="audit down"),
    ):
        await _replace(session, app_id, storage)  # pyright: ignore[reportArgumentType]

    assert _cv_files(tmp_path) == []
    stored = await session.scalar(
        select(Application.resume_path).where(Application.id == app_id)  # pyright: ignore[reportArgumentType]
    )
    assert stored == OLD
