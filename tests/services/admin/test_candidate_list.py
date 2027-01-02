"""Tests for the admin candidates page's list (services/admin/candidate_list.py)."""

from collections.abc import Callable
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import ApplicationStatus, JobStatus
from rs_shared.models import (
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    CompanyProfile,
    Job,
)
from rs_shared.services.admin.candidate_list import list_candidate_rows
from rs_shared.services.utils.candidate_profiles import scrub_candidate_pii

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)


async def _person(
    session: AsyncSession,
    name: str,
    email: str,
    *,
    phone: str | None = None,
    cv_text: str | None = None,
    resume_path: str | None = None,
    created_at: datetime | None = None,
) -> CandidateProfile:
    person = CandidateProfile(
        full_name=name,
        email=email,
        phone=phone,
        parsed_text=cv_text,
        resume_path=resume_path,
        **({"created_at": created_at} if created_at else {}),
    )
    session.add(person)
    await session.flush()
    return person


async def _apply(
    session: AsyncSession,
    person: CandidateProfile,
    job: Job,
    status: ApplicationStatus = ApplicationStatus.PENDING_ADMIN_REVIEW,
    at: datetime | None = None,
) -> Application:
    application = Application(
        job_id=job.id,
        candidate_id=person.id,
        status=status,
        **({"created_at": at, "updated_at": at} if at else {}),
    )
    session.add(application)
    await session.flush()
    return application


@pytest.fixture
async def jobs(
    session: AsyncSession,
    company_profile: CompanyProfile,
    make_job: Callable[..., Job],
) -> tuple[Job, Job]:
    maintenance = make_job(company_profile.id, JobStatus.PUBLISHED, title="מנהל אחזקה")
    finance = make_job(company_profile.id, JobStatus.PUBLISHED, title="Finance Lead")
    session.add_all([maintenance, finance])
    await session.flush()
    return maintenance, finance


async def _ids(session: AsyncSession, **kwargs) -> list[int]:
    page = await list_candidate_rows(session, limit=100, **kwargs)
    return [row.id for row in page.items]


@pytest.mark.asyncio
async def test_a_row_carries_contact_cv_and_applications(
    session: AsyncSession, jobs: tuple[Job, Job]
):
    noa = await _person(
        session,
        "נועה כהן",
        "noa@test.com",
        phone="050-1234567",
        resume_path="r/noa.pdf",
    )
    await _apply(session, noa, jobs[0], ApplicationStatus.INTERVIEWING)
    await _person(session, "דן לוי", "dan@test.com")

    page = await list_candidate_rows(session, sort="name")

    by_id = {r.id: r for r in page.items}
    row = by_id[noa.id]
    assert (row.full_name, row.phone, row.has_cv, row.is_deleted) == (
        "נועה כהן",
        "050-1234567",
        True,
        False,
    )
    assert [(a.job_id, a.job_title, a.status) for a in row.applications] == [
        (jobs[0].id, "מנהל אחזקה", ApplicationStatus.INTERVIEWING)
    ]
    assert row.match is None
    other = next(r for r in page.items if r.id != noa.id)
    assert (other.has_cv, other.applications) == (False, [])


@pytest.mark.asyncio
async def test_search_matches_name_email_and_phone_digits_without_a_match_line(
    session: AsyncSession,
):
    noa = await _person(session, "נועה כהן", "noa@test.com", phone="+972 50-123-4567")
    await _person(session, "דן לוי", "dan@test.com", phone="052-7654321")

    assert await _ids(session, q="כהן") == [noa.id]
    assert await _ids(session, q="NOA@") == [noa.id]
    assert await _ids(session, q="050 1234567") == [noa.id]
    assert await _ids(session, q="+972501234567") == [noa.id]
    page = await list_candidate_rows(session, q="כהן")
    assert page.items[0].match is None


@pytest.mark.asyncio
async def test_search_in_the_cv_gives_a_hebrew_snippet(session: AsyncSession):
    cv = (
        "ניסיון מקצועי בניהול נכסים ומבנים גדולים בכל רחבי הארץ\n\n"
        "שמונה שנים כמנהל אחזקה במגדלי משרדים, ניהול קבלני משנה, "
        "תקציבים ותחזוקה שוטפת של מערכות."
    )
    dana = await _person(session, "דנה", "dana@test.com", cv_text=cv)
    await _person(session, "רן", "ran@test.com", cv_text="רואה חשבון")

    page = await list_candidate_rows(session, q="מנהל אחזקה")

    assert [r.id for r in page.items] == [dana.id]
    match = page.items[0].match
    assert match is not None and match.field == "cv"
    assert "מנהל אחזקה" in match.snippet
    assert "\n" not in match.snippet
    assert match.snippet.startswith("…") and match.snippet.endswith("…")


@pytest.mark.asyncio
async def test_search_in_a_job_title_names_the_title(
    session: AsyncSession, jobs: tuple[Job, Job]
):
    noa = await _person(session, "נועה", "noa@test.com")
    await _apply(session, noa, jobs[0])
    other = await _person(session, "רן", "ran@test.com")
    await _apply(session, other, jobs[1])

    page = await list_candidate_rows(session, q="אחזקה")

    assert [r.id for r in page.items] == [noa.id]
    assert page.items[0].match is not None
    assert (page.items[0].match.field, page.items[0].match.snippet) == (
        "job",
        "מנהל אחזקה",
    )
    # The chip list still shows every application of the person.
    assert len(page.items[0].applications) == 1


@pytest.mark.asyncio
async def test_a_cv_hit_wins_over_a_job_hit_and_a_name_hit_over_both(
    session: AsyncSession, jobs: tuple[Job, Job]
):
    both = await _person(session, "אלי", "eli@test.com", cv_text="עבד באחזקה שנים")
    await _apply(session, both, jobs[0])
    named = await _person(session, "אחזקה בע", "named@test.com", cv_text="אחזקה")
    await _apply(session, named, jobs[0])

    page = await list_candidate_rows(session, q="אחזקה", sort="name")

    by_id = {r.id: r.match for r in page.items}
    assert by_id[both.id] is not None and by_id[both.id].field == "cv"  # type: ignore[union-attr]
    assert by_id[named.id] is None


@pytest.mark.asyncio
async def test_like_wildcards_in_the_query_are_literal(session: AsyncSession):
    await _person(session, "נועה", "noa@test.com", cv_text="רגיל")

    assert await _ids(session, q="%%") == []
    assert await _ids(session, q="__") == []


@pytest.mark.asyncio
async def test_the_cv_text_is_not_loaded_without_a_search(session: AsyncSession):
    await _person(session, "נועה", "noa@test.com", cv_text="טקסט " * 50)
    session.expire_all()

    page = await list_candidate_rows(session)

    assert page.items[0].match is None


@pytest.mark.asyncio
async def test_snippet_is_case_insensitive_for_latin_text(session: AsyncSession):
    ran = await _person(
        session, "רן", "ran@test.com", cv_text="Senior Maintenance Manager"
    )

    page = await list_candidate_rows(session, q="maintenance")

    assert [r.id for r in page.items] == [ran.id]
    assert page.items[0].match is not None
    assert "Maintenance" in page.items[0].match.snippet


@pytest.mark.asyncio
async def test_stage_and_job_filters(session: AsyncSession, jobs: tuple[Job, Job]):
    a = await _person(session, "א", "a@test.com")
    b = await _person(session, "ב", "b@test.com")
    c = await _person(session, "ג", "c@test.com")
    await _apply(session, a, jobs[0], ApplicationStatus.INTERVIEWING)
    await _apply(session, a, jobs[1], ApplicationStatus.PENDING_ADMIN_REVIEW)
    await _apply(session, b, jobs[1], ApplicationStatus.INTERVIEWING)
    assert c.id is not None

    assert set(await _ids(session, stage=ApplicationStatus.INTERVIEWING)) == {
        a.id,
        b.id,
    }
    assert await _ids(session, job_id=jobs[0].id) == [a.id]
    # One application with both: a is interviewing for job 0, only pending for job 1.
    assert await _ids(
        session, stage=ApplicationStatus.INTERVIEWING, job_id=jobs[1].id
    ) == [b.id]
    assert await _ids(session, no_applications=True) == [c.id]


@pytest.mark.asyncio
async def test_has_cv_filter(session: AsyncSession):
    with_cv = await _person(session, "א", "a@test.com", resume_path="r/a.pdf")
    without = await _person(session, "ב", "b@test.com")

    assert await _ids(session, has_cv=True) == [with_cv.id]
    assert await _ids(session, has_cv=False) == [without.id]


@pytest.mark.asyncio
async def test_deleted_people_only_with_the_flag_and_keep_their_applications(
    session: AsyncSession, jobs: tuple[Job, Job]
):
    gone = await _person(session, "נועה כהן", "noa@test.com", cv_text="אחזקה")
    await _apply(session, gone, jobs[0])
    live = await _person(session, "דן", "dan@test.com")
    scrub_candidate_pii(gone)
    await session.flush()

    assert await _ids(session) == [live.id]
    page = await list_candidate_rows(session, include_deleted=True, sort="created_at")
    by_id = {r.id: r for r in page.items}
    assert set(by_id) == {gone.id, live.id}
    assert by_id[gone.id].is_deleted is True
    assert len(by_id[gone.id].applications) == 1
    # The scrubbed CV text can't be searched.
    assert await _ids(session, q="אחזקה", include_deleted=True) == [
        gone.id
    ]  # via the job title only


@pytest.mark.asyncio
async def test_last_activity_is_the_latest_application_note_or_own_action(
    session: AsyncSession, jobs: tuple[Job, Job]
):
    old = NOW - timedelta(days=60)
    signup_only = await _person(session, "א", "a@test.com", created_at=old)
    applied = await _person(session, "ב", "b@test.com", created_at=old)
    application = await _apply(session, applied, jobs[0], at=NOW - timedelta(days=10))
    noted = await _person(session, "ג", "c@test.com", created_at=old)
    noted_app = await _apply(session, noted, jobs[0], at=NOW - timedelta(days=30))
    session.add(
        ApplicationNote(
            application_id=noted_app.id,
            body="שיחה",
            created_at=NOW - timedelta(days=2),
        )
    )
    audited = await _person(session, "ד", "d@test.com", created_at=old)
    session.add(
        AuditLog(
            action="candidate.profile_update",
            target_type="CandidateProfile",
            target_id=audited.id,
            created_at=NOW - timedelta(days=1),
        )
    )
    await session.flush()

    page = await list_candidate_rows(session)

    assert [r.id for r in page.items] == [
        audited.id,
        noted.id,
        applied.id,
        signup_only.id,
    ]
    got = {r.id: r.last_activity for r in page.items}
    assert got[signup_only.id] == old
    assert got[applied.id] == application.updated_at


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("sort", "order"),
    [
        ("activity", None),
        ("activity", "asc"),
        ("created_at", None),
        ("name", None),
        ("name", "desc"),
    ],
)
async def test_every_sort_pages_without_repeats_or_gaps(
    session: AsyncSession, sort: str, order: str | None
):
    # Equal names and equal sign-up times, so the id has to break every tie.
    for i in range(7):
        await _person(
            session, "כהן" if i % 2 else "לוי", f"p{i}@test.com", created_at=NOW
        )

    seen: list[int] = []
    cursor = None
    pages = 0
    while True:
        page = await list_candidate_rows(
            session,
            cursor=cursor,
            limit=3,
            sort=sort,
            order=order,  # type: ignore[arg-type]
        )
        seen += [r.id for r in page.items]
        pages += 1
        cursor = page.next_cursor
        if cursor is None:
            break
    whole = await list_candidate_rows(session, limit=100, sort=sort, order=order)  # type: ignore[arg-type]

    assert pages == 3
    assert len(set(seen)) == 7
    assert seen == [r.id for r in whole.items]


@pytest.mark.asyncio
async def test_name_sort_is_a_to_z_and_a_cursor_from_another_sort_is_refused(
    session: AsyncSession,
):
    from rs_shared.services.exceptions import InvalidCursorError

    for i, name in enumerate(["תמר", "אבי", "מיכל"]):
        await _person(session, name, f"p{i}@test.com")

    page = await list_candidate_rows(session, sort="name", limit=2)
    assert [r.full_name for r in page.items] == ["אבי", "מיכל"]
    with pytest.raises(InvalidCursorError):
        await list_candidate_rows(session, sort="created_at", cursor=page.next_cursor)


@pytest.mark.asyncio
async def test_filters_and_search_combine(session: AsyncSession, jobs: tuple[Job, Job]):
    a = await _person(session, "א", "a@test.com", cv_text="אחזקה", resume_path="r/a")
    b = await _person(session, "ב", "b@test.com", cv_text="אחזקה")
    await _apply(session, a, jobs[1], ApplicationStatus.OFFER)
    await _apply(session, b, jobs[1], ApplicationStatus.OFFER)

    assert set(await _ids(session, q="אחזקה", stage=ApplicationStatus.OFFER)) == {
        a.id,
        b.id,
    }
    assert await _ids(
        session, q="אחזקה", stage=ApplicationStatus.OFFER, has_cv=True
    ) == [a.id]
