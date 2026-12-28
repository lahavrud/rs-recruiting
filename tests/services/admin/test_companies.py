"""Unit tests for admin_companies service layer."""

from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import get_password_hash
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import UserRole
from rs_shared.models import (
    ActivationToken,
    Application,
    CandidateProfile,
    CompanyProfile,
    Job,
    PasswordResetToken,
    RefreshToken,
    User,
)
from rs_shared.schemas import (
    CompanyProfileAdminCreate,
    CompanyProfileCreate,
    UserCreate,
)
from rs_shared.services.admin.companies import (
    approve_company,
    count_companies_awaiting_approval,
    delete_active_company,
    list_active_companies,
    list_pending_companies,
    reject_company,
)
from rs_shared.services.admin.company_profiles import admin_create_company
from rs_shared.services.admin.maintenance import purge_expired_activation_tokens
from rs_shared.services.auth.registration import (
    CompanyRegistrationData,
    register_company_user,
)
from rs_shared.services.exceptions import (
    CompanyNotFoundError,
    CompanyNotPendingError,
    InvalidCursorError,
)
from tests.conftest import FAKE_LOGO as _LOGO
from tests.conftest import FAKE_SIG_B64 as _SIG


def _company_create(email: str, name: str) -> UserCreate:
    return UserCreate(
        email=email,
        password="SecurePass1!",
        company_profile=CompanyProfileCreate(
            name=name,
            company_id="123456789",
            address="רח׳ הדוגמה 1, תל אביב",
            contact_first_name="ישראל",
            contact_last_name="ישראלי",
            contact_mobile_phone="0501234567",
        ),
    )


async def _register(data: UserCreate, session: AsyncSession) -> User:
    result = await register_company_user(
        data,
        session,
        _LOGO,
        "logo.png",
        CompanyRegistrationData(
            logo_content_type="image/png", agreement_signature=_SIG
        ),
    )
    await session.commit()
    return result.user


# ── list_pending_companies ────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_list_pending_companies_empty(session: AsyncSession):
    page = await list_pending_companies(session)
    assert page.items == []
    assert page.next_cursor is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_pending_companies(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    await _register(_company_create("p1@example.com", "Company 1"), session)
    await _register(_company_create("p2@example.com", "Company 2"), session)

    # Active company should not appear
    user = await _register(_company_create("active@example.com", "Active Co"), session)
    res = await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
    res.scalar_one().is_active = True
    await session.commit()

    page = await list_pending_companies(session)
    assert len(page.items) == 2
    emails = {c.user.email for c in page.items}
    assert emails == {"p1@example.com", "p2@example.com"}
    assert all(not c.user.is_active for c in page.items)
    assert page.next_cursor is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_pending_companies_paginates(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    for i in range(5):
        await _register(
            _company_create(f"pend{i}@example.com", f"Pending {i}"), session
        )

    seen: list[str] = []
    cursor: str | None = None
    while True:
        page = await list_pending_companies(session, cursor=cursor, limit=2)
        seen.extend(item.user.email for item in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert len(seen) == 5
    assert len(set(seen)) == 5


# ── count_companies_awaiting_approval ─────────────────────────────────────────


@pytest.mark.asyncio
async def test_count_companies_awaiting_approval_empty(session: AsyncSession):
    assert await count_companies_awaiting_approval(session) == 0


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_count_companies_awaiting_approval(mock_email, session: AsyncSession):
    """Counts registered, unapproved companies; leaves out active ones and the
    approved ones whose activation link is still unused (they wait on the company)."""
    mock_email.return_value = "job-id"
    await _register(_company_create("w1@example.com", "Waiting 1"), session)
    await _register(_company_create("w2@example.com", "Waiting 2"), session)
    active = await _register(_company_create("act@example.com", "Active"), session)
    approved = await _register(_company_create("appr@example.com", "Approved"), session)
    res = await session.execute(select(User).where(User.id == active.id))  # pyright: ignore[reportArgumentType]
    res.scalar_one().is_active = True
    session.add(
        ActivationToken(
            token_hash="approved-not-activated",
            user_id=approved.id,  # pyright: ignore[reportArgumentType]
            expires_at=datetime.now(timezone.utc) + timedelta(hours=48),
        )
    )
    await session.commit()

    assert await count_companies_awaiting_approval(session) == 2
    # The pending list still shows all three inactive ones.
    page = await list_pending_companies(session)
    assert len(page.items) == 3


@pytest.mark.asyncio
async def test_count_companies_awaiting_approval_ignores_other_roles(
    session: AsyncSession,
):
    """An inactive candidate (not yet activated) is not a company awaiting approval."""
    session.add(
        User(
            email="cand@example.com",
            hashed_password=get_password_hash("SecurePass1!"),
            role=UserRole.CANDIDATE,
            is_active=False,
        )
    )
    await session.commit()
    assert await count_companies_awaiting_approval(session) == 0


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_pending_companies_awaiting_approval_first(
    mock_email, session: AsyncSession
):
    """Companies awaiting approval come before the approved ones not yet
    activated, newest first within each, across page boundaries."""
    mock_email.return_value = "job-id"
    users = [
        await _register(_company_create(f"o{i}@example.com", f"Order {i}"), session)
        for i in range(5)
    ]
    # Registered oldest (0) to newest (4); 1 and 3 were approved.
    base = datetime.now(timezone.utc) - timedelta(days=10)
    for i, u in enumerate(users):
        u.created_at = base + timedelta(days=i)
    for i in (1, 3):
        session.add(
            ActivationToken(
                token_hash=f"approved-{i}",
                user_id=users[i].id,  # pyright: ignore[reportArgumentType]
                expires_at=datetime.now(timezone.utc) + timedelta(hours=48),
            )
        )
    await session.commit()

    seen: list[tuple[str, bool]] = []
    cursor: str | None = None
    while True:
        page = await list_pending_companies(session, cursor=cursor, limit=2)
        seen.extend((c.user.email, c.invitation_sent) for c in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert seen == [
        ("o4@example.com", False),
        ("o2@example.com", False),
        ("o0@example.com", False),
        ("o3@example.com", True),
        ("o1@example.com", True),
    ]
    assert await count_companies_awaiting_approval(session) == 3


async def _pending_view(session: AsyncSession) -> list[tuple[str, bool, bool]]:
    """Every pending row as (email, invitation_sent, link_expired), in list order."""
    page = await list_pending_companies(session)
    return [(c.user.email, c.invitation_sent, c.link_expired) for c in page.items]


@pytest.mark.asyncio
@patch("rs_shared.services.admin.company_approval.queue_email")
@patch("rs_shared.services.admin.company_approval.generate_signed_contract")
@patch("rs_shared.services.admin.company_approval.get_storage_provider")
@patch("rs_shared.services.auth.registration.queue_email")
async def test_expired_approval_link_is_back_with_the_admin_across_the_purge(
    mock_reg_email, mock_storage, mock_pdf, mock_approve_email, session: AsyncSession
):
    """An approved company whose 48 h link expired unused waits on the admin:
    counted, listed with the awaiting ones and marked ``link_expired``. The
    nightly purge deleting the dead token changes nothing the admin sees but
    the mark, and re-approving sends a live link that moves it back."""
    mock_reg_email.return_value = "job-id"
    mock_approve_email.return_value = "job-id"
    mock_storage.return_value.download_file = AsyncMock(return_value=b"sig")
    mock_storage.return_value.upload_file = AsyncMock(return_value="contract.pdf")
    mock_pdf.return_value = b"%PDF-fake"
    user = await _register(_company_create("exp@example.com", "Expired"), session)
    token = ActivationToken(
        token_hash="expired-link",
        user_id=user.id,  # pyright: ignore[reportArgumentType]
        expires_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    session.add(token)
    await session.commit()

    assert await count_companies_awaiting_approval(session) == 1
    assert await _pending_view(session) == [("exp@example.com", False, True)]

    # 31 days past expiry, the nightly purge deletes the dead token.
    token.expires_at = datetime.now(timezone.utc) - timedelta(days=31)
    await session.commit()
    assert await purge_expired_activation_tokens(session) == 1
    await session.commit()

    assert await count_companies_awaiting_approval(session) == 1
    assert await _pending_view(session) == [("exp@example.com", False, False)]

    await approve_company(user.id, session)
    await session.commit()

    assert await count_companies_awaiting_approval(session) == 0
    assert await _pending_view(session) == [("exp@example.com", True, False)]


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_pending_list_shows_a_company_once_whatever_its_tokens(
    mock_email, session: AsyncSession
):
    """Approval replaces an unused token, so two should never coexist; if they
    do, the company is still one row, judged by its latest link."""
    mock_email.return_value = "job-id"
    live = await _register(_company_create("live@example.com", "Live"), session)
    dead = await _register(_company_create("dead@example.com", "Dead"), session)
    now = datetime.now(timezone.utc)
    for i, (u, expires) in enumerate(
        [
            (live, now - timedelta(days=3)),
            (live, now + timedelta(hours=40)),
            (dead, now - timedelta(days=5)),
            (dead, now - timedelta(days=2)),
        ]
    ):
        session.add(
            ActivationToken(
                token_hash=f"two-{i}",
                user_id=u.id,  # pyright: ignore[reportArgumentType]
                expires_at=expires,
            )
        )
    await session.commit()

    view = await _pending_view(session)
    assert view == [
        ("dead@example.com", False, True),
        ("live@example.com", True, False),
    ]
    assert await count_companies_awaiting_approval(session) == 1


# ── reject_company ────────────────────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.admin.companies.queue_email")
async def test_reject_company_success(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    user = await _register(_company_create("reject@example.com", "Reject Co"), session)
    user_id = user.id

    cp_res = await session.execute(
        select(CompanyProfile).where(CompanyProfile.user_id == user_id)  # pyright: ignore[reportArgumentType]
    )
    cp_id = cp_res.scalar_one().id

    await reject_company(user_id, session)
    await session.commit()

    assert (
        await session.execute(select(User).where(User.id == user_id))  # pyright: ignore[reportArgumentType]
    ).scalar_one_or_none() is None
    assert (
        await session.execute(
            select(CompanyProfile).where(CompanyProfile.id == cp_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one_or_none() is None


@pytest.mark.asyncio
@patch("rs_shared.services.admin.companies.queue_email")
@patch("rs_shared.services.admin.companies.get_storage_provider")
async def test_reject_company_deletes_s3_files(
    mock_storage, mock_email, session: AsyncSession
):
    """S3 files (logo + signature) are deleted once a rejection commits."""
    mock_email.return_value = "job-id"
    mock_storage.return_value.delete_file = AsyncMock(return_value=True)
    user = await _register(
        _company_create("reject2@example.com", "Reject2 Co"), session
    )

    async with transactional(session):
        await reject_company(user.id, session)

    assert mock_storage.return_value.delete_file.call_count >= 1


@pytest.mark.asyncio
async def test_reject_company_not_found(session: AsyncSession):
    with pytest.raises(CompanyNotFoundError):
        await reject_company(99999, session)


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_reject_company_already_approved(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    user = await _register(
        _company_create("rejectactive@example.com", "Active Co"), session
    )
    db_user = (
        await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
    ).scalar_one()
    db_user.is_active = True
    await session.commit()

    with pytest.raises(CompanyNotPendingError):
        await reject_company(user.id, session)


@pytest.mark.asyncio
async def test_reject_company_wrong_role(session: AsyncSession):
    admin = User(
        email="rejectadmin@example.com",
        hashed_password=get_password_hash("password"),
        role=UserRole.ADMIN,
        is_active=False,
    )
    session.add(admin)
    await session.commit()

    with pytest.raises(CompanyNotPendingError):
        await reject_company(admin.id, session)


# ── list_active_companies ─────────────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_active_companies_empty(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    # Pending company should not appear
    await _register(_company_create("pending@example.com", "Pending Co"), session)
    page = await list_active_companies(session)
    assert page.items == []
    assert page.next_cursor is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_active_companies(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    for email, name in [("a@example.com", "A Co"), ("b@example.com", "B Co")]:
        user = await _register(_company_create(email, name), session)
        db_user = (
            await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
        ).scalar_one()
        db_user.is_active = True
    await session.commit()

    page = await list_active_companies(session)
    assert len(page.items) == 2
    emails = {c.user.email for c in page.items}
    assert emails == {"a@example.com", "b@example.com"}
    assert all(c.user.is_active for c in page.items)


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_active_companies_paginates(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    for i in range(5):
        user = await _register(
            _company_create(f"act{i}@example.com", f"Active {i}"), session
        )
        db_user = (
            await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
        ).scalar_one()
        db_user.is_active = True
    await session.commit()

    seen: list[str] = []
    cursor: str | None = None
    while True:
        page = await list_active_companies(session, cursor=cursor, limit=2)
        seen.extend(item.user.email for item in page.items)
        if page.next_cursor is None:
            break
        cursor = page.next_cursor

    assert len(seen) == 5
    assert len(set(seen)) == 5


@pytest.mark.asyncio
async def test_list_active_companies_includes_admin_created_profiles(
    session: AsyncSession,
):
    """Profiles created directly by admins (user_id=None) appear in the active list.

    Regression test for the transaction-boundary bug where admin-created profiles
    were persisted to the DB but invisible in every admin list view, because the
    query required an INNER JOIN with a user row.
    """
    payload = CompanyProfileAdminCreate(
        name="ללא חשבון",
        company_id="111222333",
        address="רח' כלשהי 1",
        contact_email="lelo-heshbon@example.com",
        contact_first_name="אורי",
        contact_last_name="ישיר",
        contact_mobile_phone="0501234567",
    )
    await admin_create_company(payload, session)
    await session.commit()

    page = await list_active_companies(session)

    assert len(page.items) == 1
    item = page.items[0]
    assert item.user is None
    assert item.company_profile.name == "ללא חשבון"
    assert item.company_profile.user_id is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_active_companies_sort_by_name(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    for email, name in [("b@example.com", "Bravo Co"), ("a@example.com", "Alpha Co")]:
        user = await _register(_company_create(email, name), session)
        db_user = (
            await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
        ).scalar_one()
        db_user.is_active = True
    await session.commit()

    page = await list_active_companies(session, sort="name", order="asc")
    assert [c.company_profile.name for c in page.items] == ["Alpha Co", "Bravo Co"]


@pytest.mark.asyncio
@pytest.mark.parametrize("order", ["asc", "desc"])
async def test_list_active_companies_join_date_order_is_stable_across_pages(
    order: str, session: AsyncSession
):
    """The admin's "joined" sort is `created_at`: ties (profiles made in one
    batch) fall back to the id in the same direction, so paging with a keyset
    neither repeats nor skips a company."""
    base = datetime(2026, 1, 1, tzinfo=timezone.utc)
    # Two pairs share a timestamp; ids follow creation order.
    stamps = [0, 0, 5, 9, 9, 12, 12]
    ids: list[int] = []
    for i, days in enumerate(stamps):
        created = await admin_create_company(
            CompanyProfileAdminCreate(
                name=f"Company {i}",
                company_id=f"{100000000 + i}",
                address="רח' כלשהי 1",
                contact_email=f"join{i}@example.com",
                contact_first_name="אורי",
                contact_last_name="ישיר",
                contact_mobile_phone="0501234567",
            ),
            session,
        )
        profile = (
            await session.execute(
                select(CompanyProfile).where(CompanyProfile.id == created.id)  # pyright: ignore[reportArgumentType]
            )
        ).scalar_one()
        profile.created_at = base + timedelta(days=days)
        ids.append(created.id)
    await session.commit()

    seen: list[int] = []
    cursor = None
    while True:
        page = await list_active_companies(
            session,
            cursor=cursor,
            limit=2,
            sort="created_at",
            order=order,  # pyright: ignore[reportArgumentType]
        )
        seen.extend(item.company_profile.id for item in page.items)
        cursor = page.next_cursor
        if cursor is None:
            break

    expected = sorted(
        ids, key=lambda cid: (stamps[ids.index(cid)], cid), reverse=order == "desc"
    )
    assert seen == expected


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_list_active_companies_cursor_rejects_sort_change(
    mock_email, session: AsyncSession
):
    mock_email.return_value = "job-id"
    for i in range(15):
        user = await _register(
            _company_create(f"act{i}@example.com", f"Active {i}"), session
        )
        db_user = (
            await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
        ).scalar_one()
        db_user.is_active = True
    await session.commit()

    page = await list_active_companies(session, limit=10, sort="created_at")
    assert page.next_cursor is not None

    with pytest.raises(InvalidCursorError):
        await list_active_companies(session, cursor=page.next_cursor, sort="name")


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_delete_active_company_with_activation_and_refresh_tokens(
    mock_email, session: AsyncSession
):
    """delete_active_company removes ActivationToken + RefreshToken rows before
    deleting the user, preventing FK constraint violations on fully-activated
    company accounts.
    """
    mock_email.return_value = "job-id"
    user = await _register(_company_create("fk@example.com", "FK Co"), session)
    user_id = user.id

    from datetime import datetime, timezone

    # Simulate an activation token (as created by the approval flow).
    act_token = ActivationToken(
        token_hash="fake-act-token-hash",
        user_id=user_id,
        expires_at=datetime(2099, 1, 1, tzinfo=timezone.utc),
        used=True,
    )
    # Simulate a refresh token (as stored after the company logs in).
    ref_token = RefreshToken(
        token_hash="fake-hash",
        user_id=user_id,
        expires_at=datetime(2099, 1, 1, tzinfo=timezone.utc),
    )
    session.add(act_token)
    session.add(ref_token)
    await session.commit()

    await delete_active_company(user_id, session)
    await session.commit()

    result = await session.execute(
        select(User).where(User.id == user_id)  # pyright: ignore[reportArgumentType]
    )
    assert result.scalar_one_or_none() is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_delete_active_company_with_password_reset_token(
    mock_email, session: AsyncSession
):
    """Regression: PasswordResetToken (added in e7f3a2b1c8d4) FK-references
    user.id. Deleting a company that ever requested a password reset used to
    raise a FK violation. The CASCADE migration c4d2a8f1e9b7 fixed it.
    """
    mock_email.return_value = "job-id"
    user = await _register(
        _company_create("pwreset@example.com", "PwReset Co"), session
    )
    user_id = user.id

    from datetime import datetime, timezone

    reset_token = PasswordResetToken(
        token_hash="fake-reset-hash",
        user_id=user_id,
        expires_at=datetime(2099, 1, 1, tzinfo=timezone.utc),
        used=False,
    )
    session.add(reset_token)
    await session.commit()

    await delete_active_company(user_id, session)
    await session.commit()

    assert (
        await session.execute(select(User).where(User.id == user_id))  # pyright: ignore[reportArgumentType]
    ).scalar_one_or_none() is None
    assert (
        await session.execute(
            select(PasswordResetToken).where(
                PasswordResetToken.user_id == user_id  # type: ignore[arg-type]
            )
        )
    ).scalar_one_or_none() is None


# ── delete_active_company ─────────────────────────────────────────────────────


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
@patch("rs_shared.services.admin.companies.get_storage_provider")
async def test_delete_active_company_deletes_s3_files(
    mock_storage, mock_email, session: AsyncSession
):
    """The logo is deleted after commit; the signed agreement stays in storage.

    The retention itself is tested in
    ``tests/services/admin/test_retained_documents.py``.
    """
    mock_email.return_value = "job-id"
    mock_storage.return_value.delete_file = AsyncMock(return_value=True)
    user = await _register(
        _company_create("delfiles@example.com", "DelFiles Co"), session
    )
    db_user = (
        await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
    ).scalar_one()
    db_user.is_active = True
    cp = (
        await session.execute(
            select(CompanyProfile).where(CompanyProfile.user_id == user.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()
    # Registration's mock storage gives the logo and signature one key.
    cp.logo_url = "logos/own-logo.png"
    signature = cp.agreement_signature_url
    await session.commit()

    async with transactional(session):
        await delete_active_company(user.id, session)

    deleted = [c.args[0] for c in mock_storage.return_value.delete_file.call_args_list]
    assert deleted == ["logos/own-logo.png"]
    assert signature not in deleted


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_delete_active_company_no_jobs(mock_email, session: AsyncSession):
    mock_email.return_value = "job-id"
    user = await _register(_company_create("del@example.com", "Del Co"), session)
    db_user = (
        await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
    ).scalar_one()
    db_user.is_active = True
    await session.commit()
    user_id = user.id

    await delete_active_company(user_id, session)
    await session.commit()

    assert (
        await session.execute(select(User).where(User.id == user_id))  # pyright: ignore[reportArgumentType]
    ).scalar_one_or_none() is None


@pytest.mark.asyncio
@patch("rs_shared.services.auth.registration.queue_email")
async def test_delete_active_company_cascades_jobs_and_applications(
    mock_email, session: AsyncSession
):
    mock_email.return_value = "job-id"
    user = await _register(
        _company_create("cascade@example.com", "Cascade Co"), session
    )
    db_user = (
        await session.execute(select(User).where(User.id == user.id))  # pyright: ignore[reportArgumentType]
    ).scalar_one()
    db_user.is_active = True
    await session.flush()

    cp = (
        await session.execute(
            select(CompanyProfile).where(CompanyProfile.user_id == user.id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one()

    job = Job(
        title="Engineer",
        short_description="Short blurb for testing.",
        description="Desc",
        requirements=[{"text": "Python"}, {"text": "Req 2"}, {"text": "Req 3"}],
        location="TLV",
        company_id=cp.id,
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job)
    await session.flush()

    candidate = CandidateProfile(
        full_name="Test Candidate",
        email="cand@example.com",
        phone="050-000-0000",
    )
    session.add(candidate)
    await session.flush()

    app = Application(job_id=job.id, candidate_id=candidate.id)
    session.add(app)
    await session.commit()

    job_id = job.id
    app_id = app.id
    user_id = user.id

    await delete_active_company(user_id, session)
    await session.commit()

    assert (
        await session.execute(select(User).where(User.id == user_id))  # pyright: ignore[reportArgumentType]
    ).scalar_one_or_none() is None
    assert (
        await session.execute(select(Job).where(Job.id == job_id))  # pyright: ignore[reportArgumentType]
    ).scalar_one_or_none() is None
    assert (
        await session.execute(
            select(Application).where(Application.id == app_id)  # pyright: ignore[reportArgumentType]
        )
    ).scalar_one_or_none() is None


@pytest.mark.asyncio
async def test_delete_active_company_not_found(session: AsyncSession):
    with pytest.raises(CompanyNotFoundError):
        await delete_active_company(99999, session)
