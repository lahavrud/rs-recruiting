"""CV summary task implementation (consumer side).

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
    """Extract a candidate's CV text and summarize it for the admin.

    Steps: download resume → extract text → store ``parsed_text`` → summarize
    (Cohere chat, ``generation.py``) → store ``resume_summary``. Idempotent —
    safe under SQS at-least-once redelivery (recomputes the same text and a
    fresh summary). The name is historical: nothing is matched or embedded.

    Skips cleanly (leaving prior ``parsed_text``/``resume_summary`` untouched)
    when there is no resume or the file yields no extractable text (e.g.
    legacy ``.doc``).
    """
    from rs_shared.core.services.cv_extraction import extract_text
    from rs_shared.core.services.generation import get_generation_provider
    from rs_shared.core.services.storage import get_storage_provider
    from rs_shared.models import CandidateProfile

    async with async_session() as session:
        async with transactional(session):
            profile = await session.get(CandidateProfile, candidate_id)
            if profile is None or not profile.resume_path:
                logger.info(
                    "match_skipped_no_resume", extra={"candidate_id": candidate_id}
                )
                return

            content = await get_storage_provider().download_file(profile.resume_path)
            ext = _extension_of(profile.resume_filename or profile.resume_path)
            text = extract_text(content, ext)
            if not text:
                logger.info(
                    "match_skipped_no_text", extra={"candidate_id": candidate_id}
                )
                return

            profile.parsed_text = text
            profile.resume_summary = await get_generation_provider().summarize_resume(
                text
            )
    logger.info("candidate_summarized", extra={"candidate_id": candidate_id})
