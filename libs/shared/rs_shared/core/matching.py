"""CV summary task implementation (consumer side).

Split out of ``tasks.py`` to keep that module focused on the SQS
producer/registry plumbing. The ``enqueue_*`` wrappers and ``TASK_REGISTRY``
live in ``tasks.py`` and reference the functions defined here.

Both tasks are plain async functions (no Arq ctx arg), dispatched by the SQS
worker and run inline in local dev. Both are idempotent so SQS at-least-once
redelivery is safe.
"""

import logging
from typing import TYPE_CHECKING

from rs_shared.core.infrastructure.database import async_session
from rs_shared.core.infrastructure.transactions import transactional

if TYPE_CHECKING:
    from rs_shared.models import CandidateProfile

logger = logging.getLogger(__name__)


def _extension_of(name: str | None) -> str:
    """Bare lowercase extension (no dot) for a filename/key; '' when none."""
    if not name or "." not in name:
        return ""
    return name.rsplit(".", 1)[-1].lower()


def _clear_summary(profile: "CandidateProfile") -> None:
    """No text from the CV on file: drop a text and summary left from an
    earlier one."""
    profile.parsed_text = None
    profile.resume_summary = None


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
    """Extract a candidate's CV text and summarize it for the admin.

    Steps: download resume → extract text → store ``parsed_text`` → summarize
    (Cohere chat, ``generation.py``) → store ``resume_summary``. Idempotent —
    safe under SQS at-least-once redelivery (recomputes the same text and a
    fresh summary). The name is historical: nothing is matched or embedded.

    When there is no resume or the file yields no extractable text (e.g.
    legacy ``.doc``), it clears ``parsed_text``/``resume_summary`` instead: a
    summary must describe the CV on file, never an earlier one. If the summary
    call fails the exception propagates, so the transaction rolls back and SQS
    retries; the upload path has already cleared the old summary.
    """
    from rs_shared.core.services.cv_extraction import extract_text
    from rs_shared.core.services.generation import get_generation_provider
    from rs_shared.core.services.storage import get_storage_provider
    from rs_shared.models import CandidateProfile

    async with async_session() as session:
        async with transactional(session):
            profile = await session.get(CandidateProfile, candidate_id)
            if profile is None:
                logger.info(
                    "match_skipped_no_resume", extra={"candidate_id": candidate_id}
                )
                return
            if not profile.resume_path:
                logger.info(
                    "match_skipped_no_resume", extra={"candidate_id": candidate_id}
                )
                _clear_summary(profile)
                return

            content = await get_storage_provider().download_file(profile.resume_path)
            ext = _extension_of(profile.resume_filename or profile.resume_path)
            text = extract_text(content, ext)
            if not text:
                logger.info(
                    "match_skipped_no_text", extra={"candidate_id": candidate_id}
                )
                _clear_summary(profile)
                return

            profile.parsed_text = text
            profile.resume_summary = await get_generation_provider().summarize_resume(
                text
            )
    logger.info("candidate_summarized", extra={"candidate_id": candidate_id})
