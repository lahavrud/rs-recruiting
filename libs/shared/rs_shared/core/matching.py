"""CV text (and optional summary) task implementation (consumer side).

Split out of ``tasks.py`` to keep that module focused on the SQS
producer/registry plumbing. The ``enqueue_*`` wrappers and ``TASK_REGISTRY``
live in ``tasks.py`` and reference the functions defined here.

Both tasks are plain async functions (no Arq ctx arg), dispatched by the SQS
worker and run inline in local dev. Both are idempotent so SQS at-least-once
redelivery is safe.
"""

import logging

from rs_shared.core.infrastructure.database import async_session
from rs_shared.core.infrastructure.transactions import transactional

logger = logging.getLogger(__name__)


def _extension_of(name: str | None) -> str:
    """Bare lowercase extension (no dot) for a filename/key; '' when none."""
    if not name or "." not in name:
        return ""
    return name.rsplit(".", 1)[-1].lower()


async def embed_job_task(job_id: int) -> None:
    """Retired: job embeddings are gone. Acks a leftover ``embed_job`` message.

    Messages enqueued before this release can still arrive. Kept registered so
    they are acknowledged instead of redelivered into the DLQ (an unknown task
    is never acked); it calls no provider.
    """
    # TODO(phase 2): remove, with TaskName.EMBED_JOB and its TASK_REGISTRY
    # entry, after the first release past v0.24.0 has drained the queue.
    logger.info("embed_job_retired", extra={"job_id": job_id})


async def match_candidate_task(candidate_id: int) -> None:
    """Extract a candidate's CV text, and summarize it when that is enabled.

    Steps: download resume → extract text → store ``parsed_text`` (read by the
    admin candidates search). Only with ``settings.cv_summary_enabled`` (off
    since 2027-01-02) does it then summarize (Cohere chat, ``generation.py``)
    and store ``resume_summary``; with it off no provider is called and
    ``resume_summary`` is left as it is, so the summaries already stored stay
    (the upload path still clears a replaced CV's summary). Idempotent — safe
    under SQS at-least-once redelivery (recomputes the same text, and a fresh
    summary when enabled). The name is historical: nothing is matched or
    embedded.

    When there is no resume or the file yields no extractable text (e.g.
    legacy ``.doc``), it clears ``parsed_text`` instead, and ``resume_summary``
    too when summaries are enabled: a summary must describe the CV on file,
    never an earlier one. If the summary call fails the exception propagates,
    so the transaction rolls back and SQS retries; the upload path has already
    cleared the old summary. The same goes for a fault of the extraction child
    that is not the file's (see ``cv_extraction``); a fault of the file itself
    yields no text.

    Before writing, the row is re-read under ``FOR UPDATE``. If the CV was
    removed or replaced, or the profile deleted, while this run downloaded and
    summarized, nothing is written: the newer state wins.
    """
    from rs_shared.core.infrastructure.config import settings
    from rs_shared.core.services.cv_extraction import extract_text
    from rs_shared.core.services.generation import get_generation_provider
    from rs_shared.core.services.storage import get_storage_provider
    from rs_shared.models import CandidateProfile

    summarize = settings.cv_summary_enabled  # one answer for the whole run
    async with async_session() as session:
        async with transactional(session):
            profile = await session.get(CandidateProfile, candidate_id)
            if profile is None or profile.deleted_at is not None:
                # Gone or erased: the CV must not be downloaded or sent to the
                # summary provider.
                logger.info(
                    "match_skipped_no_resume", extra={"candidate_id": candidate_id}
                )
                return
            # The CV this run works from. The download and the summary call are
            # slow and hold no lock, so the row is re-read before any write.
            resume_path, resume_hash = profile.resume_path, profile.resume_hash
            text: str | None = None
            summary: str | None = None
            if not resume_path:
                logger.info(
                    "match_skipped_no_resume", extra={"candidate_id": candidate_id}
                )
            else:
                content = await get_storage_provider().download_file(resume_path)
                ext = _extension_of(profile.resume_filename or resume_path)
                text = await extract_text(content, ext) or None
                if text is None:
                    logger.info(
                        "match_skipped_no_text", extra={"candidate_id": candidate_id}
                    )
                elif summarize:
                    summary = await get_generation_provider().summarize_resume(text)

            # Lock only now, after the slow calls. A CV removed or replaced, or
            # a profile deleted (PII scrub) meanwhile, must not get this run's
            # text and summary back: the privacy policy promises they go with
            # the CV.
            await session.refresh(profile, with_for_update=True)
            if (
                profile.deleted_at is not None
                or profile.resume_path != resume_path
                or profile.resume_hash != resume_hash
            ):
                logger.info(
                    "match_skipped_cv_changed", extra={"candidate_id": candidate_id}
                )
                return
            # No CV or no text clears what an earlier CV left behind.
            profile.parsed_text = text
            if not summarize:
                return  # an existing summary stays as it is
            profile.resume_summary = summary
            if summary is None:
                return
    logger.info("candidate_summarized", extra={"candidate_id": candidate_id})
