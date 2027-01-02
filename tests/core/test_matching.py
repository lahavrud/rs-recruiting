"""Tests for the CV text/summary task and the retired embed task (core/matching.py)."""

import io
import logging
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from docx import Document

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.matching import (
    _extension_of,
    embed_job_task,
    match_candidate_task,
)
from rs_shared.enums import JobStatus
from rs_shared.models import (
    CandidateProfile,
    Job,
)
from tests.conftest import TestSessionLocal

# ---------------------------------------------------------------------------
# embed_job_task (retired) / match_candidate_task (CV text, optional summary)
# ---------------------------------------------------------------------------


@pytest.fixture
def summary_on(monkeypatch):
    """CV summaries enabled (``CV_SUMMARY_ENABLED``; off by default)."""
    monkeypatch.setattr(settings, "cv_summary_enabled", True)


def _make_resume_docx(text: str) -> bytes:
    doc = Document()
    for line in text.split("\n"):
        doc.add_paragraph(line)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


async def _make_published_job(company_id: int, **overrides) -> int:
    defaults = dict(
        company_id=company_id,
        title="Senior Python Developer",
        short_description="Backend python role on a small team.",
        description="We need python fastapi postgresql backend experience.",
        requirements=[
            {"text": "Python"},
            {"text": "FastAPI"},
            {"text": "PostgreSQL"},
        ],
        tags=["python", "backend"],
        location="Tel Aviv",
        salary_min=15000,
        salary_max=25000,
        status=JobStatus.PUBLISHED,
    )
    defaults.update(overrides)
    async with TestSessionLocal() as s:
        job = Job(**defaults)
        s.add(job)
        await s.commit()
        await s.refresh(job)
        return job.id


async def _make_candidate_with_resume() -> int:
    async with TestSessionLocal() as s:
        c = CandidateProfile(
            full_name="Match Me",
            email="match@example.com",
            resume_path="uploads/resumes/match.docx",
            resume_filename="match.docx",
        )
        s.add(c)
        await s.commit()
        await s.refresh(c)
        return c.id


@pytest.mark.asyncio
async def test_embed_job_task_acks_without_embedding(company_profile, caplog):
    """A leftover embed_job message is logged and acked: no provider, no write."""
    job_id = await _make_published_job(company_profile.id)
    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        caplog.at_level(logging.INFO, logger="rs_shared.core.matching"),
    ):
        await embed_job_task(job_id)  # returns, so the worker acks it

    assert [r.getMessage() for r in caplog.records] == ["embed_job_retired"]
    async with TestSessionLocal() as s:
        job = await s.get(Job, job_id)
        assert job.embedding is None


def _storage_returning(content: bytes) -> MagicMock:
    storage = MagicMock()
    storage.download_file = AsyncMock(return_value=content)
    return storage


@pytest.mark.asyncio
async def test_match_candidate_task_summarizes_resume_without_embedding(
    company_profile, summary_on
):
    """Extracts the CV text and stores its summary; nothing is embedded."""
    candidate_id = await _make_candidate_with_resume()
    storage = _storage_returning(
        _make_resume_docx(
            "Experienced Python developer. FastAPI and PostgreSQL backend engineer."
        )
    )

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
    ):
        await match_candidate_task(candidate_id)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text and "Python" in candidate.parsed_text
        assert candidate.resume_summary == "סיכום לדוגמה"  # FakeGenerationProvider
        assert candidate.embedding is None


def _generation_spy() -> MagicMock:
    generation = MagicMock()
    generation.summarize_resume = AsyncMock(return_value="סיכום חדש")
    return generation


@pytest.mark.asyncio
async def test_match_candidate_task_off_by_default_stores_text_without_a_summary(
    company_profile,
):
    """By default (summaries off) the CV text is stored and no generation
    provider is asked: no Cohere request, no summary written."""
    assert settings.cv_summary_enabled is False
    candidate_id = await _make_candidate_with_resume()
    storage = _storage_returning(_make_resume_docx("Python backend developer."))
    generation = _generation_spy()

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
        patch(
            "rs_shared.core.services.generation.get_generation_provider",
            return_value=generation,
        ) as factory,
    ):
        await match_candidate_task(candidate_id)

    factory.assert_not_called()
    generation.summarize_resume.assert_not_called()
    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text and "Python" in candidate.parsed_text
        assert candidate.resume_summary is None


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("fields", "content"),
    [
        # A CV with text: the text is refreshed, the summary kept.
        (
            dict(resume_path="uploads/resumes/keep.docx", resume_filename="keep.docx"),
            "docx",
        ),
        # A CV that yields no text (legacy .doc), and no CV at all: the text
        # is cleared as before, but a stored summary is never overwritten.
        (
            dict(
                resume_path="uploads/resumes/legacy.doc", resume_filename="legacy.doc"
            ),
            "doc",
        ),
        (dict(), None),
    ],
    ids=["text", "no-text", "no-cv"],
)
async def test_match_candidate_task_off_keeps_a_stored_summary(
    test_db, fields, content
):
    """With summaries off an existing summary stays as it is (it may be used
    later); only the upload path clears a replaced CV's summary."""
    candidate_id = await _make_candidate(
        parsed_text="old text", resume_summary="סיכום קיים", **fields
    )
    storage = _storage_returning(
        _make_resume_docx("Python developer.")
        if content == "docx"
        else b"\xd0\xcf\x11\xe0 legacy binary doc"
    )
    generation = _generation_spy()

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
        patch(
            "rs_shared.core.services.generation.get_generation_provider",
            return_value=generation,
        ),
    ):
        await match_candidate_task(candidate_id)

    generation.summarize_resume.assert_not_called()
    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.resume_summary == "סיכום קיים"
        if content == "docx":
            assert candidate.parsed_text and "Python" in candidate.parsed_text
        else:
            assert candidate.parsed_text is None


@pytest.mark.asyncio
async def test_match_candidate_task_recompute_is_idempotent(company_profile):
    """Re-running on the same resume stores the same text, not a duplicate or
    divergent one — important since SQS redelivers at least once."""
    candidate_id = await _make_candidate_with_resume()
    storage = _storage_returning(
        _make_resume_docx("Python fastapi postgresql backend developer.")
    )

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
    ):
        await match_candidate_task(candidate_id)
        async with TestSessionLocal() as s:
            first = await s.get(CandidateProfile, candidate_id)
            first_text, first_summary = first.parsed_text, first.resume_summary

        await match_candidate_task(candidate_id)  # re-run

    async with TestSessionLocal() as s:
        second = await s.get(CandidateProfile, candidate_id)
        assert second.parsed_text == first_text
        assert second.resume_summary == first_summary


@pytest.mark.asyncio
async def test_match_candidate_task_no_resume_is_noop(test_db):
    async with TestSessionLocal() as s:
        c = CandidateProfile(full_name="No Resume", email="nores@example.com")
        s.add(c)
        await s.commit()
        await s.refresh(c)
        candidate_id = c.id

    with patch("rs_shared.core.matching.async_session", TestSessionLocal):
        await match_candidate_task(candidate_id)  # no resume_path → no-op

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


async def _make_candidate(**fields) -> int:
    async with TestSessionLocal() as s:
        c = CandidateProfile(full_name="Stale", email="stale@example.com", **fields)
        s.add(c)
        await s.commit()
        await s.refresh(c)
        return c.id


@pytest.mark.asyncio
async def test_match_candidate_task_without_resume_clears_a_stale_summary(
    test_db, summary_on
):
    """A summary left from a removed CV (e.g. before removal cleared it) goes."""
    candidate_id = await _make_candidate(
        parsed_text="old text", resume_summary="סיכום ישן"
    )

    with patch("rs_shared.core.matching.async_session", TestSessionLocal):
        await match_candidate_task(candidate_id)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


@pytest.mark.asyncio
async def test_match_candidate_task_without_text_clears_a_stale_summary(
    test_db, summary_on
):
    """A CV that yields no text (legacy .doc) leaves no earlier CV's summary."""
    candidate_id = await _make_candidate(
        resume_path="uploads/resumes/legacy.doc",
        resume_filename="legacy.doc",
        parsed_text="old text",
        resume_summary="סיכום ישן",
    )
    storage = _storage_returning(b"\xd0\xcf\x11\xe0 legacy binary doc")

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
    ):
        await match_candidate_task(candidate_id)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


@pytest.mark.asyncio
async def test_match_candidate_task_failed_summary_propagates_and_writes_nothing(
    company_profile, summary_on
):
    """A failed summary call raises (so SQS retries) and rolls the text back;
    the upload already cleared the old summary, so none is shown meanwhile."""
    candidate_id = await _make_candidate_with_resume()
    storage = _storage_returning(_make_resume_docx("Python developer."))
    generation = MagicMock()
    generation.summarize_resume = AsyncMock(side_effect=RuntimeError("cohere down"))

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
        patch(
            "rs_shared.core.services.generation.get_generation_provider",
            return_value=generation,
        ),
        pytest.raises(RuntimeError, match="cohere down"),
    ):
        await match_candidate_task(candidate_id)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


async def _summarize_after(concurrent) -> MagicMock:
    """A generation provider whose summary call first commits ``concurrent``
    from another session: the race with a slow Cohere call."""

    async def summarize(text: str) -> str:
        await concurrent()
        return "סיכום של קורות החיים הישנים"

    generation = MagicMock()
    generation.summarize_resume = AsyncMock(side_effect=summarize)
    return generation


async def _run_racing(candidate_id: int, concurrent) -> None:
    storage = _storage_returning(_make_resume_docx("Python developer."))
    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
        patch(
            "rs_shared.core.services.generation.get_generation_provider",
            return_value=await _summarize_after(concurrent),
        ),
    ):
        await match_candidate_task(candidate_id)


@pytest.mark.asyncio
async def test_match_candidate_task_does_not_restore_a_removed_cvs_summary(
    company_profile, summary_on
):
    """The CV is removed while the summary is generated: the task must not
    write the old CV's text and summary back."""
    from rs_shared.services.candidate.profile import remove_resume

    candidate_id = await _make_candidate_with_resume()

    async def remove_concurrently() -> None:
        async with TestSessionLocal() as other:
            profile = await other.get(CandidateProfile, candidate_id)
            await remove_resume(profile, AsyncMock(), other)
            await other.commit()

    await _run_racing(candidate_id, remove_concurrently)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.resume_path is None
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


@pytest.mark.asyncio
async def test_match_candidate_task_does_not_restore_a_scrubbed_profiles_summary(
    company_profile, summary_on
):
    """The profile is deleted (PII scrub) while the summary is generated: the
    tombstone must stay without the CV's text and summary."""
    from rs_shared.services.utils.candidate_profiles import scrub_candidate_pii

    candidate_id = await _make_candidate_with_resume()

    async def scrub_concurrently() -> None:
        async with TestSessionLocal() as other:
            profile = await other.get(CandidateProfile, candidate_id)
            scrub_candidate_pii(profile)
            await other.commit()

    await _run_racing(candidate_id, scrub_concurrently)

    async with TestSessionLocal() as s:
        candidate = await s.get(CandidateProfile, candidate_id)
        assert candidate.deleted_at is not None
        assert candidate.parsed_text is None
        assert candidate.resume_summary is None


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("resume.PDF", "pdf"),
        ("uploads/resumes/a.b.docx", "docx"),
        ("no_extension", ""),
        ("", ""),
        (None, ""),
    ],
)
def test_extension_of(name, expected):
    assert _extension_of(name) == expected


@pytest.mark.asyncio
async def test_match_candidate_task_skips_an_erased_profile_before_any_cv_read(
    company_profile, summary_on
):
    """A profile erased while the task waited in the queue: its CV is neither
    downloaded nor sent to the summary provider."""
    from datetime import datetime, timezone

    candidate_id = await _make_candidate_with_resume()
    async with TestSessionLocal() as s:
        c = await s.get(CandidateProfile, candidate_id)
        c.deleted_at = datetime.now(timezone.utc)
        await s.commit()
    storage = _storage_returning(_make_resume_docx("Should never be read."))
    generation = MagicMock()
    generation.summarize_resume = AsyncMock(return_value="x")

    with (
        patch("rs_shared.core.matching.async_session", TestSessionLocal),
        patch(
            "rs_shared.core.services.storage.get_storage_provider", return_value=storage
        ),
        patch(
            "rs_shared.core.services.generation.get_generation_provider",
            return_value=generation,
        ),
    ):
        await match_candidate_task(candidate_id)

    storage.download_file.assert_not_called()
    generation.summarize_resume.assert_not_called()
    async with TestSessionLocal() as s:
        c = await s.get(CandidateProfile, candidate_id)
        assert c.parsed_text is None and c.resume_summary is None
