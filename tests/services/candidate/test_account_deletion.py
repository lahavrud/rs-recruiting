"""Service-level tests for candidate GDPR account deletion (#611)."""

from __future__ import annotations

import asyncio
import secrets
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.security import get_password_hash, hash_token
from rs_shared.core.infrastructure.transactions import transactional
from rs_shared.enums import ApplicationStatus, UserRole
from rs_shared.models import (
    AccountDeletionToken,
    Application,
    ApplicationNote,
    AuditLog,
    CandidateProfile,
    Job,
    User,
)
from rs_shared.services.admin import _candidates_purge
from rs_shared.services.admin.application_resume import replace_application_resume
from rs_shared.services.candidate.account_deletion import (
    check_deletion_token,
    confirm_deletion,
    request_account_deletion,
)
from rs_shared.services.exceptions import InvalidAccountDeletionTokenError
from tests.conftest import (
    TestSessionLocal,
    assert_profile_lock_first,
    recorded_sql,
    wait_for_lock_waiter,
)

_NOW = datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Factories
# ---------------------------------------------------------------------------


async def _make_user(
    session: AsyncSession,
    *,
    email: str = "cand@test.com",
    is_active: bool = True,
) -> User:
    user = User(
        email=email,
        hashed_password=get_password_hash("Secret1!"),  # pragma: allowlist secret
        role=UserRole.CANDIDATE,
        is_active=is_active,
    )
    session.add(user)
    await session.flush()
    return user


async def _make_profile(
    session: AsyncSession,
    *,
    user: User | None = None,
    email: str = "cand@test.com",
) -> CandidateProfile:
    profile = CandidateProfile(
        user_id=user.id if user else None,
        full_name="Test Candidate",
        email=email,
        phone="050-0000001",
        linkedin_url="https://linkedin.com/in/test",
    )
    session.add(profile)
    await session.flush()
    return profile


async def _make_job(session: AsyncSession, company_with_user) -> Job:
    company = company_with_user
    from rs_shared.enums import JobStatus

    job = Job(
        title="Dev",
        company_id=company.id,
        status=JobStatus.PUBLISHED,
        location="TLV",
        short_description="Dev role on a small backend team.",
        description="A development role.",
        requirements=[{"text": "Python"}],
        tags=[],
        salary_min=15000,
        salary_max=25000,
    )
    session.add(job)
    await session.flush()
    return job


async def _make_application(
    session: AsyncSession,
    *,
    profile: CandidateProfile,
    job: Job,
    resume_path: str | None = None,
) -> Application:
    app = Application(
        candidate_id=profile.id,
        job_id=job.id,
        status=ApplicationStatus.PENDING_ADMIN_REVIEW,
        resume_path=resume_path,
    )
    session.add(app)
    await session.flush()
    return app


def _mock_storage(fail_delete: bool = False) -> MagicMock:
    storage = MagicMock()
    if fail_delete:
        storage.delete_file = AsyncMock(side_effect=Exception("S3 error"))
    else:
        storage.delete_file = AsyncMock(return_value=True)
    return storage


def _make_deletion_token_row(
    profile: CandidateProfile,
    *,
    used: bool = False,
    expires_at: datetime | None = None,
) -> tuple[str, AccountDeletionToken]:
    raw = secrets.token_urlsafe(32)
    record = AccountDeletionToken(
        token_hash=hash_token(raw),
        candidate_profile_id=profile.id,
        expires_at=expires_at or (_NOW + timedelta(hours=24)),
        used=used,
    )
    return raw, record


# ---------------------------------------------------------------------------
# request_account_deletion
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_request_deletion_sends_email_for_known_email(session):
    user = await _make_user(session, email="known@test.com")
    await _make_profile(session, user=user, email="known@test.com")
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ) as mock_queue:
        await request_account_deletion("known@test.com", session)

    mock_queue.assert_called_once()
    result = await session.execute(
        select(AccountDeletionToken).where(
            AccountDeletionToken.candidate_profile_id  # type: ignore[arg-type]
            == (
                await session.execute(
                    select(CandidateProfile).where(
                        CandidateProfile.email == "known@test.com"  # type: ignore[arg-type]
                    )
                )
            )
            .scalar_one()
            .id
        )
    )
    assert result.scalar_one_or_none() is not None


@pytest.mark.asyncio
async def test_request_deletion_finds_a_profile_typed_in_another_case(session):
    """The request is lowercased; an older profile kept its typed case."""
    await _make_profile(session, email="Mixed.Case@test.com")
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ) as mock_queue:
        await request_account_deletion("mixed.case@test.com", session)

    mock_queue.assert_called_once()


@pytest.mark.asyncio
async def test_request_deletion_targets_the_account_profile_of_a_case_pair(session):
    """A guest profile kept the typed case and has the applications; the
    account's own profile is lowercase. The request is for the account."""
    guest = await _make_profile(session, email="Pair.Del@test.com")
    user = await _make_user(session, email="pair.del@test.com")
    linked = await _make_profile(session, user=user, email="pair.del@test.com")
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ):
        await request_account_deletion("pair.del@test.com", session)

    token = (await session.execute(select(AccountDeletionToken))).scalars().one()
    assert token.candidate_profile_id == linked.id
    assert token.candidate_profile_id != guest.id


@pytest.mark.asyncio
async def test_request_deletion_silent_for_unknown_email(session):
    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ) as mock_queue:
        await request_account_deletion("nobody@test.com", session)

    mock_queue.assert_not_called()


@pytest.mark.asyncio
async def test_request_deletion_silent_for_already_deleted_profile(session):
    profile = await _make_profile(session, email="gone@test.com")
    profile.deleted_at = _NOW - timedelta(days=1)
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ) as mock_queue:
        await request_account_deletion("gone@test.com", session)

    mock_queue.assert_not_called()


@pytest.mark.asyncio
async def test_request_deletion_rate_limit_blocks_after_3(session):
    profile = await _make_profile(session, email="rl@test.com")
    # Seed 3 existing tokens within the last 24h.
    for _ in range(3):
        _, rec = _make_deletion_token_row(profile)
        session.add(rec)
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ) as mock_queue:
        await request_account_deletion("rl@test.com", session)

    mock_queue.assert_not_called()


@pytest.mark.asyncio
async def test_request_deletion_writes_audit_event(session):
    user = await _make_user(session, email="audit@test.com")
    await _make_profile(session, user=user, email="audit@test.com")
    await session.flush()

    with patch(
        "rs_shared.services.candidate.account_deletion.queue_email",
        new_callable=AsyncMock,
    ):
        await request_account_deletion("audit@test.com", session)

    audit_rows = list(
        (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.action == "account_deletion_requested"  # type: ignore[arg-type]
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audit_rows) == 1
    assert audit_rows[0].target_type == "CandidateProfile"


# ---------------------------------------------------------------------------
# check_deletion_token
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_check_deletion_token_valid(session):
    profile = await _make_profile(session, email="chk@test.com")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    # Should not raise.
    await check_deletion_token(raw, session)


@pytest.mark.asyncio
async def test_check_deletion_token_expired_raises(session):
    profile = await _make_profile(session, email="exp_chk@test.com")
    raw, rec = _make_deletion_token_row(profile, expires_at=_NOW - timedelta(hours=1))
    session.add(rec)
    await session.flush()

    with pytest.raises(InvalidAccountDeletionTokenError):
        await check_deletion_token(raw, session)


@pytest.mark.asyncio
async def test_check_deletion_token_used_raises(session):
    profile = await _make_profile(session, email="used_chk@test.com")
    raw, rec = _make_deletion_token_row(profile, used=True)
    session.add(rec)
    await session.flush()

    with pytest.raises(InvalidAccountDeletionTokenError):
        await check_deletion_token(raw, session)


@pytest.mark.asyncio
async def test_check_deletion_token_unknown_raises(session):
    with pytest.raises(InvalidAccountDeletionTokenError):
        await check_deletion_token("completely-invalid-token", session)


# ---------------------------------------------------------------------------
# confirm_deletion
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_confirm_deletion_tombstones_profile(session, company_with_user):
    user = await _make_user(session, email="del@test.com")
    profile = await _make_profile(session, user=user, email="del@test.com")
    profile_id = profile.id
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)

    refreshed = await session.get(CandidateProfile, profile_id)
    assert refreshed is not None
    assert refreshed.deleted_at is not None
    assert refreshed.full_name == "[מחוק]"
    assert refreshed.email == f"deleted-{profile_id}@deleted"
    assert refreshed.phone is None
    assert refreshed.linkedin_url is None


@pytest.mark.asyncio
async def test_confirm_deletion_hard_deletes_user(session):
    user = await _make_user(session, email="userdel@test.com")
    profile = await _make_profile(session, user=user, email="userdel@test.com")
    user_id = user.id
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)
    await session.flush()

    assert await session.get(User, user_id) is None


@pytest.mark.asyncio
async def test_confirm_deletion_nulls_application_resume_paths(
    session, company_with_user
):
    user = await _make_user(session, email="appdel@test.com")
    profile = await _make_profile(session, user=user, email="appdel@test.com")
    job = await _make_job(session, company_with_user)
    app = await _make_application(
        session, profile=profile, job=job, resume_path="resumes/cv.pdf"
    )
    app_id = app.id
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)

    refreshed_app = await session.get(Application, app_id)
    assert refreshed_app is not None
    assert refreshed_app.resume_path is None


@pytest.mark.asyncio
async def test_confirm_deletion_deletes_resume_from_storage(session):
    user = await _make_user(session, email="stordel@test.com")
    profile = await _make_profile(session, user=user, email="stordel@test.com")
    profile.resume_path = "resumes/my-cv.pdf"
    await session.flush()
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)
    await _run_post_commit_hooks()

    storage.delete_file.assert_awaited_once_with("resumes/my-cv.pdf")


@pytest.mark.asyncio
async def test_confirm_deletion_succeeds_on_storage_failure(session):
    """Storage failure must not abort the deletion (best-effort)."""
    user = await _make_user(session, email="storefail@test.com")
    profile = await _make_profile(session, user=user, email="storefail@test.com")
    profile.resume_path = "resumes/cv.pdf"
    profile_id = profile.id
    await session.flush()
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage(fail_delete=True)
    await confirm_deletion(raw, session, storage=storage)

    refreshed = await session.get(CandidateProfile, profile_id)
    assert refreshed is not None
    assert refreshed.deleted_at is not None


@pytest.mark.asyncio
async def test_confirm_deletion_marks_token_used(session):
    user = await _make_user(session, email="tokused@test.com")
    profile = await _make_profile(session, user=user, email="tokused@test.com")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()
    token_id = rec.id

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)

    token_row = await session.get(AccountDeletionToken, token_id)
    assert token_row is not None
    assert token_row.used is True


@pytest.mark.asyncio
async def test_confirm_deletion_writes_audit_event(session):
    user = await _make_user(session, email="auditdel@test.com")
    profile = await _make_profile(session, user=user, email="auditdel@test.com")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)

    audit_rows = list(
        (
            await session.execute(
                select(AuditLog).where(
                    AuditLog.action == "account_deleted"  # type: ignore[arg-type]
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(audit_rows) == 1
    assert audit_rows[0].target_type == "CandidateProfile"


@pytest.mark.asyncio
async def test_confirm_deletion_tombstones_every_case_variant(
    session, company_with_user
):
    """One request deletes everything held under the address: the account's
    profile and an older guest profile in another case, with its
    application, each scrubbed and audited."""
    guest = await _make_profile(session, email="Pair.Gone@test.com")
    job = await _make_job(session, company_with_user)
    guest_app = await _make_application(
        session, profile=guest, job=job, resume_path="resumes/guest.pdf"
    )
    user = await _make_user(session, email="pair.gone@test.com")
    linked = await _make_profile(session, user=user, email="pair.gone@test.com")
    other = await _make_profile(session, email="someone.else@test.com")
    ids = (guest.id, linked.id, other.id, guest_app.id)
    raw, rec = _make_deletion_token_row(linked)
    session.add(rec)
    await session.flush()

    await confirm_deletion(raw, session, storage=_mock_storage())

    guest_id, linked_id, other_id, app_id = ids
    for pid in (guest_id, linked_id):
        gone = await session.get(CandidateProfile, pid)
        assert gone is not None
        assert gone.deleted_at is not None
        assert gone.email == f"deleted-{pid}@deleted"
    kept = await session.get(CandidateProfile, other_id)
    assert kept is not None
    assert kept.deleted_at is None
    app = await session.get(Application, app_id)
    assert app is not None
    assert app.resume_path is None
    audited = (
        (
            await session.execute(
                select(AuditLog.target_id).where(
                    AuditLog.action == "account_deleted"  # type: ignore[arg-type]
                )
            )
        )
        .scalars()
        .all()
    )
    assert sorted(audited) == sorted([guest_id, linked_id])


@pytest.mark.asyncio
async def test_confirm_deletion_invalid_token_raises(session):
    storage = _mock_storage()
    with pytest.raises(InvalidAccountDeletionTokenError):
        await confirm_deletion("bad-token", session, storage=storage)


@pytest.mark.asyncio
async def test_confirm_deletion_works_for_anonymous_profile(session):
    """Anonymous candidate (no User) can also be deleted."""
    profile = await _make_profile(session, email="anon@test.com")
    assert profile.user_id is None
    profile_id = profile.id
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)

    refreshed = await session.get(CandidateProfile, profile_id)
    assert refreshed is not None
    assert refreshed.deleted_at is not None


@pytest.mark.asyncio
async def test_confirm_deletion_token_reuse_raises(session_local_factory):
    """Consuming a token marks it used; replaying the same raw token must fail."""
    async with session_local_factory() as s1:
        user = await _make_user(s1, email="reuse@test.com")
        profile = await _make_profile(s1, user=user, email="reuse@test.com")
        raw, rec = _make_deletion_token_row(profile)
        s1.add(rec)
        await s1.commit()

    storage = _mock_storage()
    async with session_local_factory() as s2:
        await confirm_deletion(raw, s2, storage=storage)
        await s2.commit()

    async with session_local_factory() as s3:
        with pytest.raises(InvalidAccountDeletionTokenError):
            await confirm_deletion(raw, s3, storage=storage)


@pytest.mark.asyncio
async def test_confirm_deletion_erases_notes_and_scrubs_admin_notes(
    session, company_with_user
):
    user = await _make_user(session, email="notes@test.com")
    profile = await _make_profile(session, user=user, email="notes@test.com")
    job = await _make_job(session, company_with_user)
    app = await _make_application(session, profile=profile, job=job)
    app.admin_notes = "private remark"
    session.add_all(
        [
            ApplicationNote(application_id=app.id, body="native"),
            ApplicationNote(
                application_id=app.id, body="private remark", is_legacy=True
            ),
        ]
    )
    app_id = app.id
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.flush()

    await confirm_deletion(raw, session, storage=_mock_storage())
    await session.flush()
    session.expire_all()

    assert (await session.execute(select(ApplicationNote))).first() is None
    kept = await session.get(Application, app_id)
    assert kept is not None and kept.admin_notes is None


async def _run_post_commit_hooks() -> None:
    """Run what the service deferred, as transactional() does after its commit."""
    from rs_shared.core.infrastructure.transactions import _post_commit_hooks

    for hook in _post_commit_hooks.get() or []:
        await hook()


@pytest.mark.asyncio
async def test_confirm_deletion_deletes_every_cv_file_of_the_candidate(
    session, company_with_user
):
    """No file of the deleted candidate stays in storage: the profile's CV, an
    application's own upload (a signed-in apply with a new file), and the
    files of a case variant. Another profile's file stays, even one that a
    deleted application also pointed at. Nothing is deleted before commit."""

    async def apply(profile: CandidateProfile, path: str) -> None:
        # One live application per job and candidate: a job each.
        job = await _make_job(session, company_with_user)
        await _make_application(session, profile=profile, job=job, resume_path=path)

    guest = await _make_profile(session, email="Files.Gone@test.com")
    guest.resume_path = "resumes/guest-profile.pdf"
    await apply(guest, "resumes/guest-profile.pdf")
    user = await _make_user(session, email="files.gone@test.com")
    linked = await _make_profile(session, user=user, email="files.gone@test.com")
    linked.resume_path = "resumes/latest.pdf"
    await apply(linked, "resumes/latest.pdf")
    await apply(linked, "resumes/app-only.pdf")
    other = await _make_profile(session, email="someone.else@test.com")
    other.resume_path = "resumes/other.pdf"
    await apply(linked, "resumes/other.pdf")
    erased_ids = [guest.id, linked.id]
    raw, rec = _make_deletion_token_row(linked)
    session.add(rec)
    await session.flush()

    storage = _mock_storage()
    await confirm_deletion(raw, session, storage=storage)
    storage.delete_file.assert_not_awaited()
    await _run_post_commit_hooks()

    deleted = sorted(c.args[0] for c in storage.delete_file.await_args_list)
    assert deleted == [
        "resumes/app-only.pdf",
        "resumes/guest-profile.pdf",
        "resumes/latest.pdf",
    ]
    held = (
        await session.execute(
            select(Application.resume_path).where(
                Application.candidate_id.in_(erased_ids)  # type: ignore[union-attr]
            )
        )
    ).scalars()
    assert set(held) == {None}


@pytest.mark.asyncio
async def test_confirm_deletion_tombstones_variants_in_id_order(
    session, company_with_user
):
    """Every confirm touches the rows in the same order, so two confirms with
    tokens for different variants can't deadlock."""
    older = await _make_profile(session, email="Order.Gone@test.com")
    user = await _make_user(session, email="order.gone@test.com")
    newer = await _make_profile(session, user=user, email="order.gone@test.com")
    expected = [older.id, newer.id]
    raw, rec = _make_deletion_token_row(newer)
    session.add(rec)
    await session.flush()

    from rs_shared.services.candidate import account_deletion

    seen: list[int] = []
    real = account_deletion._tombstone

    async def spy(profile, *args, **kwargs):
        seen.append(profile.id)
        await real(profile, *args, **kwargs)

    with patch.object(account_deletion, "_tombstone", spy):
        await confirm_deletion(raw, session, storage=_mock_storage())

    assert seen == expected


# ---------------------------------------------------------------------------
# The profile lock: deletion against the CV flows
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_confirm_deletion_locks_the_profile_before_its_rows(
    session, company_with_user
):
    """The profile's lock (``lock_candidate_profile``) comes before anything
    else that locks or writes, the token's own lock included: the CV flows'
    order, and the purge's (it locks the profile, then deletes it and its token)."""
    user = await _make_user(session, email="lockfirst@test.com")
    profile = await _make_profile(session, user=user, email="lockfirst@test.com")
    job = await _make_job(session, company_with_user)
    await _make_application(session, profile=profile, job=job, resume_path="r/x.pdf")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.commit()

    with recorded_sql() as statements:
        await confirm_deletion(raw, session, storage=_mock_storage())
        await session.flush()
    assert_profile_lock_first(statements)
    token_lock = next(
        i
        for i, s in enumerate(statements)
        if "FROM accountdeletiontoken"
        in s.replace("account_deletion_token", "accountdeletiontoken")
        and s.endswith(" FOR UPDATE")
    )
    profile_locks = [
        i
        for i, s in enumerate(statements)
        if "FROM candidateprofile" in s and s.endswith(" FOR UPDATE")
    ]
    assert profile_locks and max(profile_locks) < token_lock, statements


@pytest.mark.asyncio
async def test_confirm_deletion_waits_for_an_admin_cv_replace(
    session, company_with_user
):
    """An admin replace in flight moves the CV from K to N. The deletion waits
    for it and deletes N too: before the lock it read K, and N stayed in
    storage after the candidate was gone. Neither side deadlocks."""
    user = await _make_user(session, email="race@test.com")
    profile = await _make_profile(session, user=user, email="race@test.com")
    profile.resume_path = "resumes/k.pdf"
    job = await _make_job(session, company_with_user)
    app = await _make_application(
        session, profile=profile, job=job, resume_path="resumes/k.pdf"
    )
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.commit()

    admin_storage = _mock_storage()
    admin_storage.upload_file = AsyncMock(return_value="resumes/n.pdf")
    deletion_storage = _mock_storage()

    async def confirm() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await confirm_deletion(raw, s, storage=deletion_storage)

    with patch(
        "rs_shared.core.tasks.enqueue_match_candidate_task", new_callable=AsyncMock
    ):
        async with TestSessionLocal() as admin, transactional(admin):
            await replace_application_resume(
                app.id,  # pyright: ignore[reportArgumentType]
                b"%PDF-1.4" + b"\x00" * 50,
                "n.pdf",
                admin_storage,
                admin,
            )
            deletion = asyncio.create_task(confirm())
            await wait_for_lock_waiter()
        await asyncio.wait_for(deletion, 10)

    deleted = {c.args[0] for c in deletion_storage.delete_file.await_args_list}
    assert "resumes/n.pdf" in deleted
    async with TestSessionLocal() as s:
        erased = await s.get(CandidateProfile, profile.id)
        assert erased is not None and erased.deleted_at is not None
        assert erased.resume_path is None


@pytest.mark.asyncio
async def test_confirm_deletion_and_purge_do_not_deadlock(session, company_with_user):
    """The purge locks a profile and then deletes it, which cascades to the
    profile's deletion token. A confirm that locked the token first and then
    waited for the profile made a cycle: Postgres aborted one of them. The
    confirm takes the profile first now, so it waits for the purge, finds the
    profile gone, and neither side fails."""
    user = await _make_user(session, email="cycle@test.com")
    profile = await _make_profile(session, user=user, email="cycle@test.com")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.commit()
    profile_id = profile.id

    async def confirm() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await confirm_deletion(raw, s, storage=_mock_storage())

    async with TestSessionLocal() as purge, transactional(purge):
        # What the purge does first: take the profile.
        await purge.execute(
            text("SELECT id FROM candidateprofile WHERE id = :id FOR UPDATE"),
            {"id": profile_id},
        )
        confirming = asyncio.create_task(confirm())
        await wait_for_lock_waiter()
        # Then delete it; the token goes with it (FK CASCADE). With the
        # confirm holding the token this is where Postgres reported a deadlock.
        await purge.execute(
            text("DELETE FROM candidateprofile WHERE id = :id"), {"id": profile_id}
        )
    await asyncio.wait_for(confirming, 10)

    async with TestSessionLocal() as s:
        assert await s.get(CandidateProfile, profile_id) is None


# ---------------------------------------------------------------------------
# A confirm that waited behind another deletion
# ---------------------------------------------------------------------------


class _PausedPurgeLock:
    """Wraps the purge's ``lock_candidate_profile``: once the real lock is taken,
    signal ``locked`` and wait for ``gate``. Pauses the REAL purge function."""

    def __init__(self) -> None:
        self.real = _candidates_purge.lock_candidate_profile
        self.locked = asyncio.Event()
        self.gate = asyncio.Event()

    async def __call__(self, session, **kw):
        row = await self.real(session, **kw)
        self.locked.set()
        await self.gate.wait()
        return row


@pytest.mark.asyncio
async def test_confirm_erases_the_case_variant_the_purge_kept(
    session, company_with_user
):
    """The purge deletes the token's own profile while the confirm waits for its
    lock; a case variant the purge kept (it has an active application) was
    already locked by the confirm. The confirm still erases it: it must not
    report success with the variant's data left."""
    from rs_shared.enums import JobStatus
    from rs_shared.services.admin.candidates import CANDIDATE_RETENTION_DAYS

    own = await _make_profile(
        session,
        user=await _make_user(session, email="variant@test.com"),
        email="variant@test.com",
    )
    guest = await _make_profile(session, email="Variant@Test.com")
    expired = await _make_job(session, company_with_user)
    expired.status = JobStatus.CLOSED
    expired.closed_at = _NOW - timedelta(days=CANDIDATE_RETENTION_DAYS + 30)
    open_job = await _make_job(session, company_with_user)
    session.add(
        Application(
            job_id=expired.id,
            candidate_id=own.id,
            status=ApplicationStatus.JOB_CLOSED,
        )
    )
    await _make_application(
        session, profile=guest, job=open_job, resume_path="resumes/guest.pdf"
    )
    raw, rec = _make_deletion_token_row(own)
    session.add(rec)
    await session.commit()
    own_id, guest_id = own.id, guest.id
    assert own_id < guest_id

    pause = _PausedPurgeLock()
    storage = _mock_storage()

    async def purge() -> int:
        async with TestSessionLocal() as s, transactional(s):
            return await _candidates_purge.purge_expired_candidates(s)

    async def confirm() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await confirm_deletion(raw, s, storage=storage)

    with (
        patch.object(_candidates_purge, "lock_candidate_profile", pause),
        patch.object(
            _candidates_purge, "get_storage_provider", lambda: _mock_storage()
        ),
    ):
        purging = asyncio.create_task(purge())
        await asyncio.wait_for(pause.locked.wait(), 5)
        confirming = asyncio.create_task(confirm())
        await wait_for_lock_waiter()
        pause.gate.set()
        assert await asyncio.wait_for(purging, 10) == 1
        await asyncio.wait_for(confirming, 10)

    async with TestSessionLocal() as s:
        assert await s.get(CandidateProfile, own_id) is None
        survivor = await s.get(CandidateProfile, guest_id)
        assert survivor is not None and survivor.deleted_at is not None
        assert survivor.email != "Variant@Test.com"
        kept = (
            await s.execute(
                select(Application.resume_path).where(
                    Application.candidate_id == guest_id  # pyright: ignore[reportArgumentType]
                )
            )
        ).scalar_one()
        assert kept is None
    assert "resumes/guest.pdf" in {
        c.args[0] for c in storage.delete_file.await_args_list
    }


@pytest.mark.asyncio
async def test_second_confirm_of_one_token_is_refused(session):
    """Two confirms of one link: the second waits for the profile lock, and
    re-reads the token under it. It sees ``used`` from the first, which
    committed meanwhile, and refuses (a stale read would let it through)."""
    user = await _make_user(session, email="twice@test.com")
    profile = await _make_profile(session, user=user, email="twice@test.com")
    raw, rec = _make_deletion_token_row(profile)
    session.add(rec)
    await session.commit()

    async def second() -> None:
        async with TestSessionLocal() as s, transactional(s):
            await confirm_deletion(raw, s, storage=_mock_storage())

    async with TestSessionLocal() as first, transactional(first):
        await confirm_deletion(raw, first, storage=_mock_storage())
        retry = asyncio.create_task(second())
        await wait_for_lock_waiter()
    with pytest.raises(InvalidAccountDeletionTokenError):
        await asyncio.wait_for(retry, 10)
