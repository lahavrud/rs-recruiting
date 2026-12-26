"""Resume-matching task implementations (consumer side).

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


def cosine_similarity_score(distance: float) -> float:
    """Map a pgvector cosine distance to a normalised match score in [0, 1].

    Raw cosine similarity (1 − distance) for full-document job/resume pairs
    peaks around 0.58–0.65 even for excellent matches, because embed-v4.0
    compresses the practical range for full-document asymmetric retrieval.
    We normalise against the observed floor (~0.28, unrelated content) and
    ceiling (~0.62, strong real-world match) so that the returned score maps
    intuitively: ~0 = no match, ~1 = excellent match.
    """
    _FLOOR = 0.28
    _CEILING = 0.62
    raw = max(0.0, min(1.0, 1.0 - float(distance)))
    return max(0.0, min(1.0, (raw - _FLOOR) / (_CEILING - _FLOOR)))


async def embed_job_task(job_id: int) -> None:
    """Compute and store a job's embedding. Triggered on publish/edit.

    No-op if the job is gone or renders to empty text. Idempotent — safe under
    SQS at-least-once redelivery (recomputes the same vector).
    """
    from rs_shared.core.services.cv_extraction import job_embedding_text
    from rs_shared.core.services.embeddings import get_embedding_provider
    from rs_shared.models import Job

    async with async_session() as session:
        async with transactional(session):
            job = await session.get(Job, job_id)
            if job is None:
                logger.info("embed_job_skipped_missing", extra={"job_id": job_id})
                return
            text = job_embedding_text(job)
            if not text:
                return
            [vector] = await get_embedding_provider().embed(
                [text], input_type="search_query"
            )
            job.embedding = vector
    logger.info("job_embedded", extra={"job_id": job_id})


async def match_candidate_task(candidate_id: int) -> None:
    """Extract and embed a candidate's CV so they can be matched against jobs.

    Steps: download resume → extract text → store ``parsed_text`` → embed →
    store ``embedding``. Idempotent — safe under SQS at-least-once redelivery
    (recomputes the same text/vector). Nothing is matched or persisted here:
    the vector is read live, by cosine distance, when the admin sorts candidates
    by AI score (``list_candidates_by_score`` in ``services.admin``).

    Skips cleanly (leaving prior ``parsed_text``/``embedding`` untouched) when
    there is no resume or the file yields no extractable text (e.g. legacy
    ``.doc``).
    """
    from rs_shared.core.services.cv_extraction import extract_text
    from rs_shared.core.services.embeddings import get_embedding_provider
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
            [vector] = await get_embedding_provider().embed(
                [text], input_type="search_document"
            )
            profile.embedding = vector
            profile.resume_summary = await get_generation_provider().summarize_resume(
                text
            )
    logger.info("candidate_embedded", extra={"candidate_id": candidate_id})
