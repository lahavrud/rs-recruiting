"""Service-layer tests for src/services/candidate/applications.py (Sprint 11 / #609)."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.enums import (
    ApplicationStatus,
    JobStatus,
    UserRole,
)
from rs_shared.models import Application, CandidateProfile, CompanyProfile, Job, User
from rs_shared.services.candidate.applications import (
    get_application_resume_key,
    get_my_application,
    list_my_applications,
)
from rs_shared.services.exceptions import ApplicationNotFoundError, InvalidCursorError
from tests.conftest import (
    CANDIDATE_STATE_BY_STATUS,
    TestSessionLocal,
    assert_profile_lock_first,
    recorded_sql,
    wait_for_lock_waiter,
)


async def _company_and_job(
    session: AsyncSession,
    *,
    company_name: str = "Acme",
    job_status: JobStatus = JobStatus.PUBLISHED,
) -> Job:
    owner = User(
        email=f"o-{company_name}@t.com",
        hashed_password=get_password_hash("S1!"),  # pragma: allowlist secret
        role=UserRole.COMPANY,
        is_active=True,
    )
    session.add(owner)
    await session.flush()
    company = CompanyProfile(
        user_id=owner.id,
        name=company_name,
        company_id="111111111",
        contact_email=owner.email,
        contact_first_name="פ",
        contact_last_name="מ",
        contact_mobile_phone="0501112222",
        address="כתובת",
    )
    session.add(company)
    await session.flush()
    job = Job(
        company_id=company.id,
        title=f"Job {company_name}",
        short_description="קצר",
        description="ארוך",
        location="ת״א",
        salary_min=10000,
        salary_max=20000,
        status=job_status,
    )
    session.add(job)
    await session.flush()
    return job


async def _candidate(session: AsyncSession, email: str) -> CandidateProfile:
    u = User(
        email=email,
        hashed_password=get_password_hash("S1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(u)
    await session.flush()
    p = CandidateProfile(
        user_id=u.id,
        full_name="Name",
        email=email,
        phone="050-000-0001",
    )
    session.add(p)
    await session.flush()
    return p


async def _app(
    session: AsyncSession,
    *,
    candidate_id: int,
    job_id: int,
    status: ApplicationStatus = ApplicationStatus.PENDING_ADMIN_REVIEW,
    resume_path: str | None = None,
) -> Application:
    a = Application(
        job_id=job_id,
        candidate_id=candidate_id,
        status=status,
        resume_path=resume_path,
    )
    session.add(a)
    await session.flush()
    return a


@pytest.mark.asyncio
async def test_list_filters_to_owner_and_excludes_withdrawn(test_db):
    async with TestSessionLocal() as session:
        j_a = await _company_and_job(session, company_name="A")
        j_b = await _company_and_job(session, company_name="B")
        j_c = await _company_and_job(session, company_name="C")
        cand = await _candidate(session, "c@test.com")
        other = await _candidate(session, "o@test.com")
        await _app(session, candidate_id=cand.id, job_id=j_a.id)
        await _app(
            session,
            candidate_id=cand.id,
            job_id=j_b.id,
            status=ApplicationStatus.WITHDRAWN,
        )
        await _app(session, candidate_id=other.id, job_id=j_c.id)
        await session.commit()

        page = await list_my_applications(session, candidate_id=cand.id)
    assert {item.job.title for item in page.items} == {"Job A"}
    assert page.next_cursor is None


@pytest.mark.asyncio
async def test_list_pagination_emits_next_cursor_when_page_full(test_db):
    async with TestSessionLocal() as session:
        cand = await _candidate(session, "p@test.com")
        for i in range(5):
            j = await _company_and_job(session, company_name=f"co-{i}")
            await _app(session, candidate_id=cand.id, job_id=j.id)
        await session.commit()

        page1 = await list_my_applications(session, candidate_id=cand.id, limit=3)
        assert len(page1.items) == 3
        assert page1.next_cursor is not None
        page2 = await list_my_applications(
            session, candidate_id=cand.id, limit=3, cursor=page1.next_cursor
        )
    assert len(page2.items) == 2
    assert page2.next_cursor is None


@pytest.mark.asyncio
async def test_list_invalid_cursor_raises(test_db):
    async with TestSessionLocal() as session:
        cand = await _candidate(session, "ic@test.com")
        await session.commit()
        with pytest.raises(InvalidCursorError):
            await list_my_applications(
                session, candidate_id=cand.id, cursor="not-a-real-cursor"
            )


@pytest.mark.asyncio
async def test_get_my_application_projects_detail_with_editable_flag(test_db):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, "d@test.com")
        a = await _app(session, candidate_id=cand.id, job_id=j.id)
        await session.commit()

        detail = await get_my_application(
            session, candidate_id=cand.id, application_id=a.id
        )
    assert detail.editable is True
    assert detail.job.closed is False
    assert detail.my_answers.service_concept is None


@pytest.mark.asyncio
async def test_get_my_application_404_when_withdrawn(test_db):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, "wd@test.com")
        a = await _app(
            session,
            candidate_id=cand.id,
            job_id=j.id,
            status=ApplicationStatus.WITHDRAWN,
        )
        await session.commit()

        with pytest.raises(ApplicationNotFoundError):
            await get_my_application(session, candidate_id=cand.id, application_id=a.id)


@pytest.mark.asyncio
async def test_get_my_application_404_when_foreign(test_db):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        owner = await _candidate(session, "owner@test.com")
        outsider = await _candidate(session, "outsider@test.com")
        a = await _app(session, candidate_id=owner.id, job_id=j.id)
        await session.commit()

        with pytest.raises(ApplicationNotFoundError):
            await get_my_application(
                session, candidate_id=outsider.id, application_id=a.id
            )


@pytest.mark.asyncio
async def test_get_application_resume_key_returns_stored_path(test_db):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, "rk@test.com")
        a = await _app(
            session,
            candidate_id=cand.id,
            job_id=j.id,
            resume_path="resumes/abc.pdf",
        )
        await session.commit()

        key = await get_application_resume_key(
            session, candidate_id=cand.id, application_id=a.id
        )
    assert key == "resumes/abc.pdf"


@pytest.mark.asyncio
async def test_get_application_resume_key_404_when_no_snapshot(test_db):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, "ns@test.com")
        a = await _app(session, candidate_id=cand.id, job_id=j.id, resume_path=None)
        await session.commit()

        with pytest.raises(ApplicationNotFoundError):
            await get_application_resume_key(
                session, candidate_id=cand.id, application_id=a.id
            )


@pytest.mark.asyncio
async def test_edit_my_application_audits_changed_field_names(test_db):
    """The admin should see that answers changed after they may have read them.
    Only field names go in the log; answers can hold personal details."""
    from unittest.mock import AsyncMock

    from sqlalchemy import select

    from rs_shared.models import AuditLog
    from rs_shared.services.candidate.applications import (
        ApplicationEditData,
        edit_my_application,
    )

    async with TestSessionLocal() as session:
        job = await _company_and_job(session)
        cand = await _candidate(session, "edit@test.com")
        app = await _app(session, candidate_id=cand.id, job_id=job.id)
        await session.commit()

        await edit_my_application(
            session,
            candidate_id=cand.id,  # type: ignore[arg-type]
            application_id=app.id,  # type: ignore[arg-type]
            data=ApplicationEditData(
                service_concept=None,
                salary_expectations="גמיש, 15-18 אלף",
                strength=None,
                growth_area=None,
                resume_bytes=None,
                resume_filename=None,
            ),
            storage=AsyncMock(),
            actor_user_id=cand.user_id,
            ip_address="203.0.113.9",
        )

        rows = (
            (
                await session.execute(
                    select(AuditLog).where(AuditLog.action == "application.edit")  # pyright: ignore[reportArgumentType]
                )
            )
            .scalars()
            .all()
        )

    [row] = rows
    assert (row.target_type, row.target_id) == ("Application", app.id)
    assert row.detail == "fields=salary_expectations"
    assert row.actor_user_id == cand.user_id
    assert "15-18" not in (row.detail or "")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "stage", [ApplicationStatus.PENDING_CONTACT, ApplicationStatus.IN_ADMIN_REVIEW]
)
async def test_admin_stages_leak_no_status_to_candidate(test_db, stage):
    """The candidate API shows only ``editable``; the new stages expose no status
    and are not editable, but may be withdrawn exactly like PENDING_ADMIN_REVIEW."""
    from rs_shared.models import AuditLog
    from rs_shared.services.candidate.applications import withdraw_my_application

    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, f"{stage.value}@test.com")
        a = await _app(session, candidate_id=cand.id, job_id=j.id, status=stage)
        await session.commit()

        page = await list_my_applications(session, candidate_id=cand.id)
        detail = await get_my_application(
            session, candidate_id=cand.id, application_id=a.id
        )

        assert [i.editable for i in page.items] == [False]
        assert detail.editable is False
        assert detail.withdrawable is True
        for payload in (page.items[0].model_dump_json(), detail.model_dump_json()):
            assert stage.value not in payload
            assert "status" not in payload.lower()
        await withdraw_my_application(
            session, candidate_id=cand.id, application_id=a.id, actor_user_id=1
        )
        await session.refresh(a)
        assert a.status == ApplicationStatus.WITHDRAWN
        rows = (
            (
                await session.execute(
                    select(AuditLog).where(
                        AuditLog.action == "application.status_change"  # pyright: ignore[reportArgumentType]
                    )
                )
            )
            .scalars()
            .all()
        )
        assert [r.detail for r in rows] == [f"{stage.value}->WITHDRAWN"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "status", [s for s in ApplicationStatus if s != ApplicationStatus.WITHDRAWN]
)
async def test_list_and_detail_carry_coarse_state_only(test_db, status):
    async with TestSessionLocal() as session:
        j = await _company_and_job(session)
        cand = await _candidate(session, f"state-{status.value}@test.com")
        a = await _app(session, candidate_id=cand.id, job_id=j.id, status=status)
        await session.commit()

        page = await list_my_applications(session, candidate_id=cand.id)
        detail = await get_my_application(
            session, candidate_id=cand.id, application_id=a.id
        )

    assert page.items[0].state.value == CANDIDATE_STATE_BY_STATUS[status]
    assert detail.state.value == CANDIDATE_STATE_BY_STATUS[status]
    for payload in (page.items[0].model_dump_json(), detail.model_dump_json()):
        assert status.value not in payload
        assert "status" not in payload.lower()


@pytest.mark.asyncio
async def test_edit_locks_the_profile_before_the_application(test_db):
    """The edit releases the old CV: profile, then application, like every CV
    flow (``lock_candidate_profile``)."""
    from unittest.mock import AsyncMock

    from rs_shared.services.candidate.applications import (
        ApplicationEditData,
        edit_my_application,
    )

    async with TestSessionLocal() as session:
        job = await _company_and_job(session)
        cand = await _candidate(session, "edit-lock@test.com")
        app = await _app(session, candidate_id=cand.id, job_id=job.id)
        await session.commit()

        with recorded_sql() as statements:
            await edit_my_application(
                session,
                candidate_id=cand.id,  # type: ignore[arg-type]
                application_id=app.id,  # type: ignore[arg-type]
                data=ApplicationEditData(
                    service_concept="x",
                    salary_expectations=None,
                    strength=None,
                    growth_area=None,
                    resume_bytes=None,
                    resume_filename=None,
                ),
                storage=AsyncMock(),
            )
        assert_profile_lock_first(statements)
        await session.rollback()


@pytest.mark.asyncio
async def test_edit_waiting_behind_an_erase_refuses_and_attaches_no_cv(
    session: AsyncSession,
):
    """The edit reaches the profile lock while an admin erase holds it. After
    the erase commits it must refuse (404) and store no CV, not point the
    erased candidate's application at a new file."""
    import asyncio
    from unittest.mock import AsyncMock, MagicMock, patch

    from rs_shared.core.infrastructure.transactions import transactional
    from rs_shared.services.admin.candidates import admin_tombstone_candidate
    from rs_shared.services.candidate.applications import (
        ApplicationEditData,
        edit_my_application,
    )

    job = await _company_and_job(session)
    cand = await _candidate(session, "edit@test.com")
    app = await _app(
        session,
        candidate_id=cand.id,
        job_id=job.id,
        resume_path="resumes/k.pdf",
    )
    await session.commit()
    cand_id, app_id = cand.id, app.id

    storage = MagicMock()
    storage.delete_file = AsyncMock(return_value=True)
    upload = AsyncMock(return_value=("resumes/n.pdf", "h"))

    async def edit() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await edit_my_application(
                s,
                candidate_id=cand_id,
                application_id=app_id,
                data=ApplicationEditData(
                    service_concept=None,
                    salary_expectations=None,
                    strength=None,
                    growth_area=None,
                    resume_bytes=b"%PDF-1.4" + b"\x00" * 50,
                    resume_filename="Jane_Doe_CV.pdf",
                ),
                storage=storage,
            )

    with patch(
        "rs_shared.services.candidate.applications.validate_and_upload_resume", upload
    ):
        async with TestSessionLocal() as admin, transactional(admin):
            await admin_tombstone_candidate(cand_id, admin, storage=storage)
            editing = asyncio.create_task(edit())
            await wait_for_lock_waiter()
        with pytest.raises(ApplicationNotFoundError):
            await asyncio.wait_for(editing, 10)

    upload.assert_not_called()
    async with TestSessionLocal() as s:
        stored = (
            await s.execute(
                select(Application.resume_path).where(Application.id == app_id)  # pyright: ignore[reportArgumentType]
            )
        ).scalar_one()
        assert stored is None


async def _edit_with_cv(application_id: int, candidate_id: int, storage) -> None:
    from rs_shared.core.infrastructure.transactions import transactional
    from rs_shared.services.candidate.applications import (
        ApplicationEditData,
        edit_my_application,
    )

    async with TestSessionLocal() as s, transactional(s):
        await edit_my_application(
            s,
            candidate_id=candidate_id,
            application_id=application_id,
            data=ApplicationEditData(
                service_concept=None,
                salary_expectations=None,
                strength=None,
                growth_area=None,
                resume_bytes=b"%PDF-1.4" + b"\x00" * 50,
                resume_filename="cv.pdf",
            ),
            storage=storage,
        )


@pytest.mark.asyncio
async def test_a_refused_edit_stores_no_cv(test_db, tmp_path):
    """The editable check runs before the upload."""
    from rs_shared.core.services.storage_local import LocalStorageProvider
    from rs_shared.services.exceptions import ApplicationNotEditableError

    async with TestSessionLocal() as session:
        job = await _company_and_job(session)
        cand = await _candidate(session, "locked.cv@test.com")
        app = await _app(
            session,
            candidate_id=cand.id,  # type: ignore[arg-type]
            job_id=job.id,  # type: ignore[arg-type]
            status=ApplicationStatus.APPROVED_BY_ADMIN,
        )
        await session.commit()
    storage = LocalStorageProvider(storage_path=str(tmp_path))

    with pytest.raises(ApplicationNotEditableError):
        await _edit_with_cv(app.id, cand.id, storage)  # type: ignore[arg-type]

    assert list((tmp_path / "resumes").iterdir()) == []


@pytest.mark.asyncio
async def test_an_edit_failing_after_the_upload_removes_the_new_cv(test_db, tmp_path):
    from unittest.mock import AsyncMock, patch

    from rs_shared.core.services.storage_local import LocalStorageProvider

    async with TestSessionLocal() as session:
        job = await _company_and_job(session)
        cand = await _candidate(session, "late.cv@test.com")
        app = await _app(
            session,
            candidate_id=cand.id,  # type: ignore[arg-type]
            job_id=job.id,  # type: ignore[arg-type]
            resume_path="resumes/old.pdf",
        )
        await session.commit()
    storage = LocalStorageProvider(storage_path=str(tmp_path))

    with (
        patch(
            "rs_shared.services.candidate.applications.record_audit_event",
            AsyncMock(side_effect=RuntimeError("audit down")),
        ),
        pytest.raises(RuntimeError, match="audit down"),
    ):
        await _edit_with_cv(app.id, cand.id, storage)  # type: ignore[arg-type]

    assert list((tmp_path / "resumes").iterdir()) == []
    async with TestSessionLocal() as s:
        stored = await s.scalar(
            select(Application.resume_path).where(Application.id == app.id)  # pyright: ignore[reportArgumentType]
        )
    assert stored == "resumes/old.pdf"
