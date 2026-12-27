"""Unit tests for services/utils/resume_upload.py — validate + upload a resume."""

import hashlib
from unittest.mock import AsyncMock

import pytest

from rs_shared.core.services.storage import StorageProvider
from rs_shared.enums import ApplicationStatus
from rs_shared.models import Application, CandidateProfile
from rs_shared.services.utils.resume_upload import (
    RESUME_MAX_BYTES,
    candidate_resume_keys,
    resume_file_in_use,
    validate_and_upload_resume,
)
from tests.conftest import make_docx, make_docx_bomb

_PDF_BYTES = b"%PDF-1.4" + b"\x00" * 50


def _fake_storage(return_key: str = "resumes/resume.pdf") -> AsyncMock:
    storage = AsyncMock(spec=StorageProvider)
    storage.upload_file.return_value = return_key
    return storage


@pytest.mark.asyncio
async def test_valid_pdf_uploads_and_returns_key_and_hash():
    storage = _fake_storage()

    key, digest = await validate_and_upload_resume(_PDF_BYTES, "resume.pdf", storage)

    assert key == "resumes/resume.pdf"
    assert digest == hashlib.sha256(_PDF_BYTES).hexdigest()
    storage.upload_file.assert_awaited_once()
    assert storage.upload_file.await_args.kwargs["content_type"] == "application/pdf"


@pytest.mark.asyncio
async def test_the_key_never_carries_the_clients_filename():
    """The provider keys on ``<parent>/<uuid><suffix>``: a name with a path in
    it used to choose the parent. Only the checked extension gets through."""
    storage = _fake_storage()
    await validate_and_upload_resume(_PDF_BYTES, "a/../../x\u202e.PDF", storage)
    assert storage.upload_file.await_args.kwargs["file_name"] == "resumes/cv.pdf"


@pytest.mark.asyncio
async def test_a_doc_is_no_longer_a_cv():
    ole = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 100
    with pytest.raises(ValueError, match="Invalid file type"):
        await validate_and_upload_resume(ole, "cv.doc", _fake_storage())


@pytest.mark.asyncio
async def test_disallowed_extension_rejected():
    with pytest.raises(ValueError, match="Invalid file type"):
        await validate_and_upload_resume(_PDF_BYTES, "resume.exe", _fake_storage())


@pytest.mark.asyncio
async def test_oversize_file_rejected():
    oversize = b"%PDF-1.4" + b"\x00" * (RESUME_MAX_BYTES + 1)
    with pytest.raises(ValueError, match="exceeds maximum"):
        await validate_and_upload_resume(oversize, "resume.pdf", _fake_storage())


@pytest.mark.asyncio
async def test_a_docx_zip_bomb_is_rejected_before_upload():
    """289 KB of this took the worker past its 512 MB when summarized."""
    storage = _fake_storage()
    with pytest.raises(ValueError, match="does not match the declared file type"):
        await validate_and_upload_resume(make_docx_bomb(), "cv.docx", storage)
    storage.upload_file.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_real_docx_uploads():
    storage = _fake_storage("resumes/cv.docx")
    key, _ = await validate_and_upload_resume(make_docx(), "cv.docx", storage)
    assert key == "resumes/cv.docx"


@pytest.mark.asyncio
async def test_forged_magic_bytes_rejected():
    """A .pdf whose bytes aren't actually a PDF is rejected before upload."""
    storage = _fake_storage()
    with pytest.raises(ValueError, match="does not match the declared file type"):
        await validate_and_upload_resume(b"not a real pdf", "resume.pdf", storage)
    storage.upload_file.assert_not_awaited()


@pytest.mark.asyncio
async def test_resume_file_in_use_counts_profiles_and_applications(
    session, published_job
):
    profile = CandidateProfile(
        full_name="Dana", email="inuse@test.com", resume_path="resumes/p.pdf"
    )
    session.add(profile)
    await session.flush()
    session.add(
        Application(
            job_id=published_job.id,
            candidate_id=profile.id,
            status=ApplicationStatus.PENDING_ADMIN_REVIEW,
            resume_path="resumes/a.pdf",
        )
    )
    await session.flush()

    assert await resume_file_in_use("resumes/p.pdf", session)
    assert await resume_file_in_use("resumes/a.pdf", session)
    assert not await resume_file_in_use("resumes/gone.pdf", session)


@pytest.mark.asyncio
async def test_candidate_resume_keys_lists_the_profile_and_application_files(
    session, published_job
):
    """Each key once, sorted; another candidate's files are not listed."""
    profile = CandidateProfile(
        full_name="Dana", email="keys@test.com", resume_path="resumes/b.pdf"
    )
    other = CandidateProfile(
        full_name="Other", email="other@test.com", resume_path="resumes/o.pdf"
    )
    session.add_all([profile, other])
    await session.flush()
    # One job: a candidate's earlier applications to it are withdrawn ones.
    for candidate, path, status in (
        (profile, "resumes/b.pdf", ApplicationStatus.JOB_CLOSED),
        (profile, None, ApplicationStatus.WITHDRAWN),
        (profile, "resumes/a.pdf", ApplicationStatus.WITHDRAWN),
        (other, "resumes/o.pdf", ApplicationStatus.JOB_CLOSED),
    ):
        session.add(
            Application(
                job_id=published_job.id,
                candidate_id=candidate.id,
                status=status,
                resume_path=path,
            )
        )
    await session.flush()

    assert await candidate_resume_keys(profile.id, profile.resume_path, session) == [
        "resumes/a.pdf",
        "resumes/b.pdf",
    ]
    assert await candidate_resume_keys(profile.id, None, session) == [
        "resumes/a.pdf",
        "resumes/b.pdf",
    ]
