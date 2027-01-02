"""Unit tests for the admin candidates service layer."""

import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, JobStatus, UserRole
from rs_shared.models import (
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    Job,
    User,
)
from rs_shared.schemas import JobAdminUpdate
from rs_shared.services.admin.application_resume import replace_application_resume
from rs_shared.services.admin.candidate_list import list_candidate_rows
from rs_shared.services.admin.candidates import (
    CANDIDATE_RETENTION_DAYS,
    admin_tombstone_candidate,
    get_candidate,
    list_candidate_activity,
    list_candidates,
    purge_expired_candidates,
)
from rs_shared.services.admin.jobs import update_job
from rs_shared.services.exceptions import (
    CandidateAlreadyDeletedError,
    CandidateNotFoundError,
    InvalidCursorError,
)
from rs_shared.services.utils.candidate_profiles import lock_candidate_profile
from tests.conftest import (
    TestSessionLocal,
    assert_profile_lock_first,
    recorded_sql,
    wait_for_lock_waiter,
)


@pytest.mark.asyncio
async def test_list_candidates_empty(session: AsyncSession):
    """Returns an empty page when no candidates exist."""
    page = await list_candidates(session)
    assert page.items == []
    assert page.next_cursor is None


@pytest.mark.asyncio
async def test_list_candidates_returns_all(
    session: AsyncSession,
    candidate_profile: CandidateProfile,
):
    """Returns all candidates with correct fields when below the page size."""
    page = await list_candidates(session)
    assert len(page.items) == 1
    assert page.items[0].id == candidate_profile.id
    assert page.items[0].email == candidate_profile.email
    assert page.next_cursor is None


@pytest.mark.asyncio
async def test_list_candidates_ordered_newest_first(session: AsyncSession):
    """Candidates are returned newest-first within a page."""
    first = CandidateProfile(
        full_name="First", email="first@test.com", phone="050-1111111"
    )
    second = CandidateProfile(
        full_name="Second", email="second@test.com", phone="050-2222222"
    )
    session.add(first)
    session.add(second)
    await session.commit()

    page = await list_candidates(session)
    assert [item.email for item in page.items] == [
        "second@test.com",
        "first@test.com",
    ]


@pytest.mark.asyncio
async def test_list_candidates_paginates_with_cursor(session: AsyncSession):
    """A multi-page traversal returns each candidate exactly once."""
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for i in range(25):
        session.add(
            CandidateProfile(
                full_name=f"User {i:02d}",
                email=f"user{i:02d}@test.com",
                phone="050-0000000",
                created_at=base + timedelta(minutes=i),
            )
        )
    await session.commit()

    seen: list[str] = []
    cursor: str | None = None
    pages = 0
    while True:
        pages += 1
        assert pages <= 5  # safety cap (25 / 10 → 3 pages, generous bound)
        page = await list_candidates(session, cursor=cursor, limit=10)
        seen.extend(item.email for item in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert len(seen) == 25
    assert len(set(seen)) == 25  # no duplicates across pages
    # Newest first across the entire traversal
    assert seen[0] == "user24@test.com"
    assert seen[-1] == "user00@test.com"


@pytest.mark.asyncio
async def test_list_candidates_sort_by_name_orders_alphabetically(
    session: AsyncSession,
):
    """`sort="name"` orders by full_name, default direction descending."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Alice", email="alice@test.com", phone="050-1111111"
            ),
            CandidateProfile(
                full_name="Bob", email="bob@test.com", phone="050-2222222"
            ),
        ]
    )
    await session.commit()

    page = await list_candidates(session, sort="name")
    assert [item.full_name for item in page.items] == ["Bob", "Alice"]


@pytest.mark.asyncio
async def test_list_candidates_sort_by_name_order_asc(session: AsyncSession):
    """`order="asc"` reverses the direction."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Alice", email="alice@test.com", phone="050-1111111"
            ),
            CandidateProfile(
                full_name="Bob", email="bob@test.com", phone="050-2222222"
            ),
        ]
    )
    await session.commit()

    page = await list_candidates(session, sort="name", order="asc")
    assert [item.full_name for item in page.items] == ["Alice", "Bob"]


@pytest.mark.asyncio
async def test_list_candidates_paginates_with_cursor_sorted_by_name(
    session: AsyncSession,
):
    """A multi-page traversal sorted by name returns each candidate once."""
    names = [f"User{i:02d}" for i in range(25)]
    session.add_all(
        [
            CandidateProfile(
                full_name=name, email=f"{name.lower()}@test.com", phone="050-0000000"
            )
            for name in names
        ]
    )
    await session.commit()

    seen: list[str] = []
    cursor: str | None = None
    pages = 0
    while True:
        pages += 1
        assert pages <= 5
        page = await list_candidates(
            session, cursor=cursor, limit=10, sort="name", order="asc"
        )
        seen.extend(item.full_name for item in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert seen == sorted(names)


@pytest.mark.asyncio
async def test_list_candidates_cursor_rejects_sort_change(session: AsyncSession):
    """A cursor minted under one sort can't be replayed against another."""
    session.add_all(
        [
            CandidateProfile(
                full_name=f"User{i:02d}",
                email=f"user{i:02d}@test.com",
                phone="050-0000000",
            )
            for i in range(15)
        ]
    )
    await session.commit()

    page = await list_candidates(session, limit=10, sort="created_at")
    assert page.next_cursor is not None

    with pytest.raises(InvalidCursorError):
        await list_candidates(session, cursor=page.next_cursor, sort="name")


@pytest.mark.asyncio
async def test_list_candidates_filters_by_q_case_insensitive(session: AsyncSession):
    """`q` substring-matches name/email/phone, case-insensitively."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Dana Cohen", email="dana@test.com", phone="0501112233"
            ),
            CandidateProfile(
                full_name="Yossi Levi", email="yossi@test.com", phone="0509998877"
            ),
        ]
    )
    await session.commit()

    page = await list_candidates(session, q="DANA")
    assert [item.email for item in page.items] == ["dana@test.com"]


@pytest.mark.asyncio
async def test_list_candidates_filters_by_q_matches_phone(session: AsyncSession):
    """`q` also matches against the phone column."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Dana Cohen", email="dana@test.com", phone="0501112233"
            ),
            CandidateProfile(
                full_name="Yossi Levi", email="yossi@test.com", phone="0509998877"
            ),
        ]
    )
    await session.commit()

    page = await list_candidates(session, q="9998877")
    assert [item.email for item in page.items] == ["yossi@test.com"]


@pytest.mark.asyncio
async def test_list_candidates_q_matches_phone_digits_only(session: AsyncSession):
    """A phone typed with separators or +972 finds the number stored either way."""
    session.add_all(
        [
            CandidateProfile(
                full_name="Dana Cohen", email="dana@test.com", phone="0501112233"
            ),
            CandidateProfile(
                full_name="Yossi Levi", email="yossi@test.com", phone="+972-50-9998877"
            ),
        ]
    )
    await session.commit()

    for q, email in [
        ("050-111 2233", "dana@test.com"),
        ("+972 50 111 2233", "dana@test.com"),
        ("050-999-8877", "yossi@test.com"),
    ]:
        page = await list_candidates(session, q=q)
        assert [item.email for item in page.items] == [email], q
    # Too few digits to be a phone search.
    assert (await list_candidates(session, q="050")).items == []


@pytest.mark.asyncio
async def test_list_candidates_blank_q_returns_all(session: AsyncSession):
    """A blank/whitespace `q` is treated as no filter."""
    session.add(
        CandidateProfile(
            full_name="Dana Cohen", email="dana@test.com", phone="0501112233"
        )
    )
    await session.commit()

    page = await list_candidates(session, q="   ")
    assert len(page.items) == 1


# ── get_candidate ─────────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_get_candidate_returns_profile(
    session: AsyncSession, candidate_profile: CandidateProfile
):
    fetched = await get_candidate(candidate_profile.id, session)
    assert fetched.id == candidate_profile.id
    assert fetched.email == candidate_profile.email


@pytest.mark.asyncio
async def test_get_candidate_not_found(session: AsyncSession):
    with pytest.raises(CandidateNotFoundError):
        await get_candidate(99999, session)


async def _person_with_a_note_then_a_cv_view(
    session: AsyncSession, job: Job, applications: int = 1
) -> tuple[CandidateProfile, datetime]:
    """A person who signed up 60 days ago, with notes on their applications 10
    days ago and an admin opening their CV today. Returns the note's time."""
    now = datetime.now(timezone.utc)
    noted = now - timedelta(days=10)
    person = CandidateProfile(
        full_name="דנה",
        email="dana-activity@test.com",
        created_at=now - timedelta(days=60),
    )
    session.add(person)
    await session.flush()
    for i in range(applications):
        app = Application(
            job_id=job.id,
            candidate_id=person.id,
            status=ApplicationStatus.PENDING_CONTACT
            if i == 0
            else ApplicationStatus.WITHDRAWN,
            created_at=now - timedelta(days=30),
            updated_at=now - timedelta(days=30),
        )
        session.add(app)
        await session.flush()
        session.add(
            ApplicationNote(application_id=app.id, body="שיחה", created_at=noted)
        )
    session.add(
        AuditLog(
            action="candidate.resume_view",
            target_type="CandidateProfile",
            target_id=person.id,
            created_at=now,
        )
    )
    await session.flush()
    return person, noted


@pytest.mark.asyncio
async def test_get_candidate_dates_the_person_as_the_list_does(
    session: AsyncSession, published_job: Job
):
    """The person page's "last activity" is the list row's: a note counts, an
    admin opening the CV does not (_candidate_activity, decided 2026-12-28)."""
    person, noted = await _person_with_a_note_then_a_cv_view(session, published_job)

    fetched = await get_candidate(person.id, session)

    assert fetched.last_activity == noted
    [row] = (await list_candidate_rows(session, q="דנה")).items
    assert row.id == person.id
    assert fetched.last_activity == row.last_activity


@pytest.mark.asyncio
async def test_get_candidate_reads_last_activity_in_one_statement(
    session: AsyncSession, published_job: Job
):
    """However many applications and notes a person has, the read is the profile,
    its user and one activity statement: no query per application."""
    person, _ = await _person_with_a_note_then_a_cv_view(
        session, published_job, applications=4
    )

    with recorded_sql() as statements:
        await get_candidate(person.id, session)

    selects = [s for s in statements if s.upper().startswith("SELECT")]
    assert len(selects) <= 3, selects


# ── list_candidate_activity ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_list_candidate_activity_not_found(session: AsyncSession):
    with pytest.raises(CandidateNotFoundError):
        await list_candidate_activity(99999, session)


@pytest.mark.asyncio
async def test_list_candidate_activity_merges_candidate_and_application_events(
    session: AsyncSession,
    candidate_profile: CandidateProfile,
    application: Application,
):
    """Audit rows for the candidate and their applications are merged, newest first."""
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    session.add(
        AuditLog(
            action="candidate.consent",
            target_type="CandidateProfile",
            target_id=candidate_profile.id,
            created_at=base,
        )
    )
    session.add(
        AuditLog(
            action="application.status_change",
            target_type="Application",
            target_id=application.id,
            detail="PENDING_ADMIN_REVIEW->APPROVED_BY_ADMIN",
            created_at=base + timedelta(minutes=1),
        )
    )
    # Unrelated row — different candidate's audit row must not leak in.
    session.add(
        AuditLog(
            action="candidate.delete",
            target_type="CandidateProfile",
            target_id=candidate_profile.id + 999,
            created_at=base + timedelta(minutes=2),
        )
    )
    await session.commit()

    page = await list_candidate_activity(candidate_profile.id, session)
    assert [r.action for r in page.items] == [
        "application.status_change",
        "candidate.consent",
    ]
    assert page.items[0].job_title == "Senior Python Developer"
    assert page.items[1].job_title is None


@pytest.mark.asyncio
async def test_list_candidate_activity_keeps_history_of_deleted_application(
    session: AsyncSession,
    candidate_profile: CandidateProfile,
    application: Application,
):
    """After an application is deleted, its rows stay on the timeline."""
    from rs_shared.services.utils.application_audit import audit_application_deletes

    session.add(
        AuditLog(
            action="application.status_change",
            target_type="Application",
            target_id=application.id,
            detail="PENDING_ADMIN_REVIEW->APPROVED_BY_ADMIN",
            created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        )
    )
    await session.commit()

    await audit_application_deletes(
        session,
        Application.id == application.id,  # pyright: ignore[reportArgumentType]
        actor_user_id=1,
    )
    await session.delete(application)
    await session.commit()

    page = await list_candidate_activity(candidate_profile.id, session)
    assert [r.action for r in page.items] == [
        "application.delete",
        "application.status_change",
    ]
    assert all(r.target_id == application.id for r in page.items)


@pytest.mark.asyncio
async def test_list_candidate_activity_empty(
    session: AsyncSession, candidate_profile: CandidateProfile
):
    page = await list_candidate_activity(candidate_profile.id, session)
    assert page.items == []
    assert page.next_cursor is None


# ── list_candidates — new filter params ─────────────────────────────────────


@pytest.mark.asyncio
async def test_list_candidates_excludes_deleted_by_default(session: AsyncSession):
    """Tombstoned profiles are hidden from the default listing."""
    from datetime import datetime, timezone

    live = CandidateProfile(full_name="Live", email="live@test.com")
    dead = CandidateProfile(
        full_name="[מחוק]",
        email="dead@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add_all([live, dead])
    await session.commit()

    page = await list_candidates(session)
    emails = [item.email for item in page.items]
    assert "live@test.com" in emails
    assert "dead@deleted" not in emails


@pytest.mark.asyncio
async def test_list_candidates_include_deleted_shows_tombstones(session: AsyncSession):
    """``include_deleted=True`` surfaces tombstoned profiles."""
    from datetime import datetime, timezone

    dead = CandidateProfile(
        full_name="[מחוק]",
        email="shown@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add(dead)
    await session.commit()

    page = await list_candidates(session, include_deleted=True)
    emails = [item.email for item in page.items]
    assert "shown@deleted" in emails


@pytest.mark.asyncio
async def test_list_candidates_has_account_filter(session: AsyncSession):
    """``has_account=True`` returns only profiles with a linked User."""
    user = User(
        email="linked@test.com",
        hashed_password="hashed",
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    linked = CandidateProfile(
        user_id=user.id, full_name="Linked", email="linked@test.com"
    )
    anon = CandidateProfile(full_name="Anon", email="anon@test.com")
    session.add_all([linked, anon])
    await session.commit()

    only_linked = await list_candidates(session, has_account=True)
    assert all(item.has_account for item in only_linked.items)
    assert all(item.email == "linked@test.com" for item in only_linked.items)

    only_anon = await list_candidates(session, has_account=False)
    assert all(not item.has_account for item in only_anon.items)
    assert all(item.email == "anon@test.com" for item in only_anon.items)


@pytest.mark.asyncio
async def test_list_candidates_items_include_admin_fields(session: AsyncSession):
    """Response items carry the ``has_account`` / ``is_deleted`` derived fields."""
    session.add(CandidateProfile(full_name="Test", email="admin_fields@test.com"))
    await session.commit()

    page = await list_candidates(session)
    item = next(i for i in page.items if i.email == "admin_fields@test.com")
    assert item.has_account is False
    assert item.is_deleted is False
    assert item.user_email is None


# ── admin_tombstone_candidate ──────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_admin_tombstone_preserves_profile_row(
    session: AsyncSession, candidate_profile: CandidateProfile
):
    """Tombstone leaves the profile row intact with deleted_at set."""
    storage = MagicMock()
    storage.delete_file = AsyncMock()

    await admin_tombstone_candidate(candidate_profile.id, session, storage=storage)
    await session.flush()

    row = await session.get(CandidateProfile, candidate_profile.id)
    assert row is not None
    assert row.deleted_at is not None
    assert row.full_name == "[מחוק]"


@pytest.mark.asyncio
async def test_admin_tombstone_preserves_applications(
    session: AsyncSession, candidate_profile: CandidateProfile
):
    """Applications are retained (with resume_path NULLed), not cascaded-deleted."""
    user = User(
        email="c-tombtest@test.com",
        hashed_password="hashed",
        role=UserRole.COMPANY,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    company = CompanyProfile(
        user_id=user.id,
        name="Tomb Co",
        company_id="123456789",
        contact_email=user.email,
        contact_first_name="א",
        contact_last_name="ב",
        contact_mobile_phone="0501234567",
        address="רח׳ הדוגמה 1, תל אביב",
    )
    session.add(company)
    await session.flush()
    job = Job(
        company_id=company.id,
        title="Role",
        short_description="Short blurb for testing.",
        description="x",
        requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="x",
        status=JobStatus.PUBLISHED,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job)
    await session.flush()
    app = Application(
        job_id=job.id,
        candidate_id=candidate_profile.id,
        status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        resume_path="resumes/cv.pdf",
    )
    session.add(app)
    await session.commit()
    await session.refresh(app)
    app_id = app.id

    storage = MagicMock()
    storage.delete_file = AsyncMock()
    await admin_tombstone_candidate(candidate_profile.id, session, storage=storage)
    await session.flush()

    app_row = await session.get(Application, app_id)
    assert app_row is not None
    assert app_row.resume_path is None


@pytest.mark.asyncio
async def test_admin_tombstone_with_resume_calls_storage(session: AsyncSession):
    candidate = CandidateProfile(
        full_name="Resume Holder",
        email="resume@test.com",
        phone="050-9999999",
        resume_path="resumes/2026/05/abc.pdf",
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)

    delete_mock = AsyncMock()
    storage = MagicMock()
    storage.delete_file = delete_mock

    await admin_tombstone_candidate(candidate.id, session, storage=storage)
    await session.commit()
    await _run_post_commit_hooks()
    delete_mock.assert_awaited_once_with("resumes/2026/05/abc.pdf")


@pytest.mark.asyncio
async def test_admin_tombstone_not_found(session: AsyncSession):
    storage = MagicMock()
    storage.delete_file = AsyncMock()
    with pytest.raises(CandidateNotFoundError):
        await admin_tombstone_candidate(99999, session, storage=storage)


@pytest.mark.asyncio
async def test_admin_tombstone_already_deleted_raises(session: AsyncSession):
    from datetime import datetime, timezone

    candidate = CandidateProfile(
        full_name="[מחוק]",
        email="already@deleted",
        deleted_at=datetime.now(timezone.utc),
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)

    storage = MagicMock()
    storage.delete_file = AsyncMock()
    with pytest.raises(CandidateAlreadyDeletedError):
        await admin_tombstone_candidate(candidate.id, session, storage=storage)


async def _make_registered_candidate(
    session: AsyncSession, *, email: str
) -> tuple[User, CandidateProfile]:
    """Create a User(role=CANDIDATE) linked 1:1 to a CandidateProfile."""
    user = User(
        email=email,
        hashed_password="hashed",
        role=UserRole.CANDIDATE,
        is_active=True,
    )
    session.add(user)
    await session.flush()
    candidate = CandidateProfile(
        user_id=user.id, full_name="Reg Candidate", email=email, phone="050-9999999"
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(user)
    await session.refresh(candidate)
    return user, candidate


@pytest.mark.asyncio
async def test_admin_tombstone_removes_backing_user(session: AsyncSession):
    user, candidate = await _make_registered_candidate(
        session, email="registered@test.com"
    )
    user_id = user.id

    with patch(
        "rs_shared.services.admin.candidates.get_storage_provider"
    ) as storage_factory:
        storage_factory.return_value.delete_file = AsyncMock()
        await admin_tombstone_candidate(candidate.id, session)
        await session.commit()

    user_row = await session.execute(
        select(User).where(User.id == user_id)  # pyright: ignore[reportArgumentType]
    )
    assert user_row.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_admin_tombstone_frees_email_for_reregistration(session: AsyncSession):
    _, candidate = await _make_registered_candidate(session, email="reuse@test.com")

    with patch(
        "rs_shared.services.admin.candidates.get_storage_provider"
    ) as storage_factory:
        storage_factory.return_value.delete_file = AsyncMock()
        await admin_tombstone_candidate(candidate.id, session)
        await session.commit()

    # No orphaned User / CandidateProfile holds the unique email hostage.
    session.add(
        User(
            email="reuse@test.com",
            hashed_password="hashed",
            role=UserRole.CANDIDATE,
            is_active=True,
        )
    )
    await session.commit()  # would raise IntegrityError if the email were taken


@pytest.mark.asyncio
async def test_admin_tombstone_anonymous_lead_tombstoned(session: AsyncSession):
    """A lead with user_id=None tombstones cleanly (no backing User to remove)."""
    candidate = await _make_candidate(session, email="lead@test.com")

    with patch(
        "rs_shared.services.admin.candidates.get_storage_provider"
    ) as storage_factory:
        storage_factory.return_value.delete_file = AsyncMock()
        await admin_tombstone_candidate(candidate.id, session)
        await session.commit()

    # The profile row is retained (tombstoned), not hard-deleted.
    row = await session.get(CandidateProfile, candidate.id)
    assert row is not None
    assert row.deleted_at is not None
    assert row.full_name == "[מחוק]"


# ── purge_expired_candidates ──────────────────────────────────────────────────


async def _make_closed_job(
    session: AsyncSession,
    company: CompanyProfile,
    *,
    closed_days_ago: int,
) -> Job:
    job = Job(
        company_id=company.id,
        title="Closed Role",
        short_description="Short blurb for testing.",
        description="x",
        requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="x",
        status=JobStatus.CLOSED,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job)
    await session.commit()
    await session.refresh(job)
    # Retention is anchored on closed_at. updated_at is deliberately left at
    # "now" so these fixtures also prove a recent edit does not hold the
    # candidate back from purge.
    job.closed_at = datetime.now(timezone.utc) - timedelta(days=closed_days_ago)
    session.add(job)
    await session.commit()
    return job


async def _make_candidate(
    session: AsyncSession, *, email: str, resume_path: str | None = None
) -> CandidateProfile:
    candidate = CandidateProfile(
        full_name="Test", email=email, phone="050-9999999", resume_path=resume_path
    )
    session.add(candidate)
    await session.commit()
    await session.refresh(candidate)
    return candidate


async def _make_app(
    session: AsyncSession,
    *,
    job: Job,
    candidate: CandidateProfile,
    status: ApplicationStatus,
) -> None:
    session.add(Application(job_id=job.id, candidate_id=candidate.id, status=status))
    await session.commit()


@pytest.mark.asyncio
async def test_purge_returns_zero_when_nothing_eligible(session: AsyncSession):
    assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_purge_removes_old_closed_non_hired(
    session: AsyncSession, company_profile: CompanyProfile
):
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(
        session, email="purge@test.com", resume_path="uploads/resumes/x.pdf"
    )
    # JOB_CLOSED is the realistic post-cascade state for an application on a
    # closed job. An *active* status here would preserve the candidate — see
    # test_purge_preserves_active_application_on_long_closed_job.
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        purged = await purge_expired_candidates(session)
        await session.commit()
        await _run_post_commit_hooks()
        factory.return_value.delete_file.assert_awaited_once_with(
            "uploads/resumes/x.pdf"
        )

    assert purged == 1
    remaining = await session.execute(
        select(CandidateProfile).where(CandidateProfile.id == candidate.id)  # pyright: ignore[reportArgumentType]
    )
    assert remaining.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_purge_preserves_hired_candidates(
    session: AsyncSession, company_profile: CompanyProfile
):
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email="hired@test.com")
    await _make_app(
        session, job=job, candidate=candidate, status=ApplicationStatus.HIRED
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_purge_preserves_recently_closed_jobs(
    session: AsyncSession, company_profile: CompanyProfile
):
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS - 30
    )
    candidate = await _make_candidate(session, email="recent@test.com")
    # Terminal, so recency of the close is the only thing preserving here.
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_purge_preserves_candidate_with_any_active_application(
    session: AsyncSession, company_profile: CompanyProfile
):
    """Mixed history: one expired application + one active should NOT purge."""
    old_closed = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    active = Job(
        company_id=company_profile.id,
        title="Open",
        short_description="Short blurb for testing.",
        description="x",
        requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="x",
        status=JobStatus.PUBLISHED,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(active)
    await session.commit()
    await session.refresh(active)

    candidate = await _make_candidate(session, email="mixed@test.com")
    # Expired history on the closed job, still in flight on the open one.
    await _make_app(
        session,
        job=old_closed,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )
    await _make_app(
        session,
        job=active,
        candidate=candidate,
        status=ApplicationStatus.PENDING_ADMIN_REVIEW,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_purge_idempotent(session: AsyncSession, company_profile: CompanyProfile):
    """Re-running on a clean state purges nothing."""
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email="idem@test.com")
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 1
        await session.commit()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_purge_removes_backing_user(
    session: AsyncSession, company_profile: CompanyProfile
):
    """A purged registered candidate leaves no orphaned User behind."""
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    user, candidate = await _make_registered_candidate(
        session, email="purge-user@test.com"
    )
    user_id = user.id
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 1
        await session.commit()

    user_row = await session.execute(
        select(User).where(User.id == user_id)  # pyright: ignore[reportArgumentType]
    )
    assert user_row.scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_purge_unaffected_by_edit_to_long_closed_job(
    session: AsyncSession, company_profile: CompanyProfile
):
    """Editing a closed job must not restart its candidates' retention clock.

    Retention is anchored on closed_at; updated_at moves on every edit, so
    keying off it let any later touch of a closed job silently re-retain
    everyone who had applied to it.
    """
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email="edited@test.com")
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    # An admin fixes a typo on the long-closed job today.
    await update_job(job.id, JobAdminUpdate(title="Corrected Title"), session)
    await session.commit()

    await session.refresh(job)
    assert job.updated_at >= datetime.now(timezone.utc) - timedelta(minutes=5)

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 1


@pytest.mark.asyncio
async def test_purge_preserves_closed_job_with_null_closed_at(
    session: AsyncSession, company_profile: CompanyProfile
):
    """An unknown close date preserves — over-retaining is the safe reading."""
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    job.closed_at = None
    session.add(job)
    await session.commit()

    candidate = await _make_candidate(session, email="nullclosed@test.com")
    # Terminal, so the NULL anchor is the only thing preserving here.
    await _make_app(
        session,
        job=job,
        candidate=candidate,
        status=ApplicationStatus.JOB_CLOSED,
    )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.parametrize(
    "status",
    [s for s in ApplicationStatus if s.is_active],
)
@pytest.mark.asyncio
async def test_purge_preserves_active_application_on_long_closed_job(
    session: AsyncSession,
    company_profile: CompanyProfile,
    status: ApplicationStatus,
):
    """An in-flight application preserves regardless of the job's age or status.

    The preserve rule used to infer "still active" from ``Job.status != CLOSED``
    rather than reading the application's own status, so an application left in
    flight on a long-closed job did not hold its candidate back — the candidate
    was purged while the pipeline still showed the application as live work.
    """
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email=f"active-{status.value}@test.com")
    await _make_app(session, job=job, candidate=candidate, status=status)

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0

    remaining = await session.execute(
        select(CandidateProfile).where(CandidateProfile.id == candidate.id)  # pyright: ignore[reportArgumentType]
    )
    assert remaining.scalar_one_or_none() is not None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "stage", [ApplicationStatus.PENDING_CONTACT, ApplicationStatus.IN_ADMIN_REVIEW]
)
async def test_purge_preserves_candidate_in_admin_stage(
    session: AsyncSession, company_profile: CompanyProfile, stage
):
    """A candidate mid-process (call due / being judged) is never purged."""
    old_closed = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email=f"{stage.value}@test.com")
    await _make_app(session, job=old_closed, candidate=candidate, status=stage)

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 0


@pytest.mark.asyncio
async def test_admin_tombstone_erases_notes_and_scrubs_admin_notes(
    session: AsyncSession, candidate_profile: CandidateProfile, application: Application
):
    """Notes are personal data: native and legacy rows go, the column is NULLed."""
    app_id = application.id
    row = await session.get(Application, app_id)
    assert row is not None
    row.admin_notes = "Spoke to Dana; she mentioned her health"
    session.add_all(
        [
            ApplicationNote(application_id=app_id, body="native"),
            ApplicationNote(application_id=app_id, body="legacy", is_legacy=True),
        ]
    )
    await session.commit()

    storage = MagicMock()
    storage.delete_file = AsyncMock()
    await admin_tombstone_candidate(candidate_profile.id, session, storage=storage)
    await session.commit()
    session.expire_all()

    assert (await session.execute(select(ApplicationNote))).first() is None
    kept = await session.get(Application, app_id)
    assert kept is not None and kept.admin_notes is None


@pytest.mark.asyncio
async def test_purge_cascades_notes_with_the_application(
    session: AsyncSession, company_profile: CompanyProfile
):
    """The nightly purge bulk-deletes applications; notes follow by DB CASCADE."""
    job = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    candidate = await _make_candidate(session, email="purge-notes@test.com")
    await _make_app(
        session, job=job, candidate=candidate, status=ApplicationStatus.JOB_CLOSED
    )
    app_id = (
        await session.execute(
            select(Application.id).where(Application.candidate_id == candidate.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    session.add(ApplicationNote(application_id=app_id, body="n"))
    await session.commit()

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 1
        await session.commit()

    assert (await session.execute(select(ApplicationNote))).first() is None


async def _run_post_commit_hooks() -> None:
    """Run what the service deferred, as transactional() does after its commit."""
    from rs_shared.core.infrastructure.transactions import _post_commit_hooks

    for hook in _post_commit_hooks.get() or []:
        await hook()


async def _app_with_file(
    session: AsyncSession,
    company: CompanyProfile,
    *,
    candidate: CandidateProfile,
    path: str,
    closed_days_ago: int,
) -> None:
    # One live application per job and candidate: a job each.
    job = await _make_closed_job(session, company, closed_days_ago=closed_days_ago)
    session.add(
        Application(
            job_id=job.id,
            candidate_id=candidate.id,
            status=ApplicationStatus.JOB_CLOSED,
            resume_path=path,
        )
    )
    await session.commit()


@pytest.mark.asyncio
async def test_admin_tombstone_deletes_every_cv_file_of_the_candidate(
    session: AsyncSession, company_profile: CompanyProfile
):
    """The application's own upload goes with the profile's CV, after commit;
    another profile's file stays even when an application pointed at it."""
    candidate = await _make_candidate(
        session, email="gone@test.com", resume_path="resumes/latest.pdf"
    )
    other = await _make_candidate(
        session, email="other@test.com", resume_path="resumes/other.pdf"
    )
    for path in ("resumes/latest.pdf", "resumes/app-only.pdf", "resumes/other.pdf"):
        await _app_with_file(
            session, company_profile, candidate=candidate, path=path, closed_days_ago=1
        )

    storage = MagicMock()
    storage.delete_file = AsyncMock()
    await admin_tombstone_candidate(candidate.id, session, storage=storage)
    storage.delete_file.assert_not_awaited()
    await _run_post_commit_hooks()

    deleted = sorted(c.args[0] for c in storage.delete_file.await_args_list)
    assert deleted == ["resumes/app-only.pdf", "resumes/latest.pdf"]
    kept = await session.get(CandidateProfile, other.id)
    assert kept is not None and kept.resume_path == "resumes/other.pdf"


@pytest.mark.asyncio
async def test_purge_deletes_every_cv_file_of_the_candidate(
    session: AsyncSession, company_profile: CompanyProfile
):
    """The retention purge deletes the application rows and, after commit,
    every file they held, not only the profile's; a file another profile uses
    stays."""
    candidate = await _make_candidate(
        session, email="expired@test.com", resume_path="resumes/latest.pdf"
    )
    other = await _make_candidate(
        session, email="other@test.com", resume_path="resumes/other.pdf"
    )
    for path in ("resumes/latest.pdf", "resumes/app-only.pdf", "resumes/other.pdf"):
        await _app_with_file(
            session,
            company_profile,
            candidate=candidate,
            path=path,
            closed_days_ago=CANDIDATE_RETENTION_DAYS + 30,
        )

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        assert await purge_expired_candidates(session) == 1
        factory.return_value.delete_file.assert_not_awaited()
        await _run_post_commit_hooks()
        deleted = sorted(
            c.args[0] for c in factory.return_value.delete_file.await_args_list
        )

    assert deleted == ["resumes/app-only.pdf", "resumes/latest.pdf"]
    kept = await session.get(CandidateProfile, other.id)
    assert kept is not None and kept.resume_path == "resumes/other.pdf"


# ── The profile lock: erase and purge against the CV flows and each other ─────


@pytest.mark.asyncio
async def test_admin_tombstone_locks_the_profile_first(
    session: AsyncSession, company_profile: CompanyProfile
):
    candidate = await _make_candidate(
        session, email="lockfirst@test.com", resume_path="resumes/a.pdf"
    )
    await _app_with_file(
        session,
        company_profile,
        candidate=candidate,
        path="resumes/a.pdf",
        closed_days_ago=1,
    )
    storage = MagicMock()
    storage.delete_file = AsyncMock()
    with recorded_sql() as statements:
        await admin_tombstone_candidate(candidate.id, session, storage=storage)
        await session.flush()
    assert_profile_lock_first(statements)


@pytest.mark.asyncio
async def test_admin_tombstone_waits_for_a_cv_replace_and_deletes_its_file(
    session: AsyncSession, company_profile: CompanyProfile
):
    """A replace in flight moves the application's CV from K to N. The erase
    waits for it and deletes N as well: it used to read K only, and N stayed
    in storage after the candidate was erased."""
    candidate = await _make_candidate(session, email="race@test.com")
    await _app_with_file(
        session,
        company_profile,
        candidate=candidate,
        path="resumes/k.pdf",
        closed_days_ago=1,
    )
    app_id = (
        await session.execute(
            select(Application.id).where(Application.candidate_id == candidate.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    replace_storage = MagicMock()
    replace_storage.upload_file = AsyncMock(return_value="resumes/n.pdf")
    replace_storage.delete_file = AsyncMock()
    erase_storage = MagicMock()
    erase_storage.delete_file = AsyncMock()

    async def erase() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await admin_tombstone_candidate(candidate.id, s, storage=erase_storage)

    with patch("rs_shared.core.tasks.enqueue_match_candidate_task", AsyncMock()):
        async with TestSessionLocal() as admin, transactional(admin):
            await replace_application_resume(
                app_id, b"%PDF-1.4" + b"\x00" * 50, "n.pdf", replace_storage, admin
            )
            erasing = asyncio.create_task(erase())
            await wait_for_lock_waiter()
        await asyncio.wait_for(erasing, 10)

    deleted = {c.args[0] for c in erase_storage.delete_file.await_args_list}
    assert "resumes/n.pdf" in deleted


@pytest.mark.asyncio
async def test_two_admin_erases_at_once_give_one_conflict(session: AsyncSession):
    """The second erase waits for the first, re-reads the profile under the
    lock and gets the 409 instead of erasing twice."""
    candidate = await _make_candidate(session, email="twice@test.com")
    storage = MagicMock()
    storage.delete_file = AsyncMock()

    async def erase() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await admin_tombstone_candidate(candidate.id, s, storage=storage)

    async with TestSessionLocal() as first, transactional(first):
        await admin_tombstone_candidate(candidate.id, first, storage=storage)
        second = asyncio.create_task(erase())
        await wait_for_lock_waiter()
    with pytest.raises(CandidateAlreadyDeletedError):
        await asyncio.wait_for(second, 10)


@pytest.mark.asyncio
async def test_purge_locks_the_profile_first(
    session: AsyncSession, company_profile: CompanyProfile
):
    candidate = await _make_candidate(
        session, email="purgelock@test.com", resume_path="resumes/a.pdf"
    )
    await _app_with_file(
        session,
        company_profile,
        candidate=candidate,
        path="resumes/a.pdf",
        closed_days_ago=CANDIDATE_RETENTION_DAYS + 30,
    )
    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        with recorded_sql() as statements:
            assert await purge_expired_candidates(session) == 1
    assert_profile_lock_first(statements)


@pytest.mark.asyncio
async def test_purge_skips_a_candidate_who_applied_while_it_waited(
    session: AsyncSession, company_profile: CompanyProfile
):
    """An apply in flight holds the profile's lock and then commits an active
    application. The purge, which chose the candidate before that, waits for
    the lock, sees the application under it and keeps the candidate."""
    candidate = await _make_candidate(session, email="applying@test.com")
    expired = await _make_closed_job(
        session, company_profile, closed_days_ago=CANDIDATE_RETENTION_DAYS + 30
    )
    await _make_app(
        session, job=expired, candidate=candidate, status=ApplicationStatus.JOB_CLOSED
    )
    open_job = Job(
        company_id=company_profile.id,
        title="Open Role",
        short_description="Short blurb for testing.",
        description="x",
        requirements=[{"text": "x"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="x",
        status=JobStatus.PUBLISHED,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(open_job)
    await session.commit()
    candidate_id, open_job_id = candidate.id, open_job.id

    async def purge() -> int:
        async with TestSessionLocal() as s, transactional(s):
            return await purge_expired_candidates(s)

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        async with TestSessionLocal() as applying, transactional(applying):
            await lock_candidate_profile(applying, profile_id=candidate_id)
            purging = asyncio.create_task(purge())
            await wait_for_lock_waiter()
            applying.add(
                Application(
                    job_id=open_job_id,
                    candidate_id=candidate_id,
                    status=ApplicationStatus.PENDING_ADMIN_REVIEW,
                )
            )
        assert await asyncio.wait_for(purging, 10) == 0

    async with TestSessionLocal() as s:
        kept = await s.get(CandidateProfile, candidate_id)
        assert kept is not None and kept.deleted_at is None


@pytest.mark.asyncio
async def test_purge_skips_a_candidate_erased_while_it_waited(
    session: AsyncSession, company_profile: CompanyProfile
):
    """An admin erase in flight: the purge waits, finds the profile tombstoned
    and leaves it (and its audit trail) alone."""
    candidate = await _make_candidate(session, email="erasing@test.com")
    await _app_with_file(
        session,
        company_profile,
        candidate=candidate,
        path="resumes/e.pdf",
        closed_days_ago=CANDIDATE_RETENTION_DAYS + 30,
    )
    candidate_id = candidate.id
    storage = MagicMock()
    storage.delete_file = AsyncMock()

    async def purge() -> int:
        async with TestSessionLocal() as s, transactional(s):
            return await purge_expired_candidates(s)

    with patch(
        "rs_shared.services.admin._candidates_purge.get_storage_provider"
    ) as factory:
        factory.return_value.delete_file = AsyncMock()
        async with TestSessionLocal() as admin, transactional(admin):
            await admin_tombstone_candidate(candidate_id, admin, storage=storage)
            purging = asyncio.create_task(purge())
            await wait_for_lock_waiter()
        assert await asyncio.wait_for(purging, 10) == 0

    async with TestSessionLocal() as s:
        erased = await s.get(CandidateProfile, candidate_id)
        assert erased is not None and erased.deleted_at is not None
