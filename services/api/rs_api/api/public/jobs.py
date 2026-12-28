"""Public endpoints (no authentication required)."""

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.ext.asyncio import AsyncSession

from rs_api.infrastructure.dependencies import get_current_user_optional
from rs_api.infrastructure.error_handling import service_exception_to_http
from rs_shared.core.infrastructure.database import get_session
from rs_shared.core.infrastructure.pagination import DEFAULT_LIMIT, CursorPage
from rs_shared.models import User
from rs_shared.schemas import JobCategoryRead, JobCategorySummary, JobPublicRead
from rs_shared.services.exceptions import JobNotFoundError
from rs_shared.services.public.job_categories import (
    CATEGORIES,
    category_counts,
    get_category,
    list_category_jobs,
    seo_description,
)
from rs_shared.services.public.jobs import (
    get_published_job,
    list_published_jobs,
    to_public_read,
)

router = APIRouter(prefix="/api/public", tags=["public"])


@router.get("/jobs", response_model=CursorPage[JobPublicRead])
async def get_public_jobs(
    response: Response,
    cursor: str | None = None,
    limit: int = DEFAULT_LIMIT,
    session: AsyncSession = Depends(get_session),
) -> CursorPage[JobPublicRead]:
    """List published jobs for the public job board, cursor-paginated."""
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"
    return await list_published_jobs(session, cursor=cursor, limit=limit)


@router.get(
    "/jobs/{job_id}",
    response_model=JobPublicRead,
)
async def get_public_job(
    job_id: int,
    session: AsyncSession = Depends(get_session),
    current_user: User | None = Depends(get_current_user_optional),
) -> JobPublicRead:
    """Get a specific published job posting.

    No authentication required. Only returns jobs with PUBLISHED status.
    When called with a candidate JWT the response includes ``my_application``
    summarizing the candidate's own non-WITHDRAWN application for this job.
    """
    try:
        return await get_published_job(job_id, session, current_user=current_user)
    except JobNotFoundError as e:
        raise service_exception_to_http(e) from e


_CACHE = "public, max-age=60, stale-while-revalidate=300"


@router.get("/job-categories", response_model=list[JobCategorySummary])
async def get_job_categories(
    response: Response, session: AsyncSession = Depends(get_session)
) -> list[JobCategorySummary]:
    """The job hubs with their open-job counts (links on /jobs and the home page)."""
    response.headers["Cache-Control"] = _CACHE
    counts = await category_counts(session)
    return [
        JobCategorySummary(slug=c.slug, name=c.name, job_count=counts[c.slug])
        for c in CATEGORIES
    ]


@router.get("/job-categories/{slug}", response_model=JobCategoryRead)
async def get_job_category(
    slug: str, response: Response, session: AsyncSession = Depends(get_session)
) -> JobCategoryRead:
    """One hub: its copy and open jobs. 404 for an unknown slug, 200 when empty."""
    category = get_category(slug)
    if category is None:
        raise HTTPException(status_code=404, detail="category_not_found")
    response.headers["Cache-Control"] = _CACHE
    jobs = await list_category_jobs(session, category)
    return JobCategoryRead(
        slug=category.slug,
        name=category.name,
        h1=category.h1,
        intro=category.intro,
        seo_title=category.seo_title,
        seo_description=seo_description(category, len(jobs)),
        article_slugs=list(category.article_slugs),
        jobs=[to_public_read(j) for j in jobs],
    )
