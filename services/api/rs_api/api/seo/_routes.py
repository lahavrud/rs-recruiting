"""FastAPI routes for /api/og/* prerender endpoints."""

import html

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import Job
from rs_shared.services.public.job_categories import (
    category_counts,
    category_slug_for,
    get_category,
    list_category_jobs,
)
from rs_shared.services.public.jobs import (
    get_published_job_orm,
    list_featured_published_jobs,
)

from . import _jsonld as jsonld
from ._content import (
    HOME_DESCRIPTION,
    HOME_TITLE,
    JOBS_DESCRIPTION,
    JOBS_HEADLINE,
    JOBS_INDEX_LIMIT,
    JOBS_TITLE,
    SITE_NAME,
)
from ._home import home_body_html
from ._hubs import hub_links_html, more_in_category_html
from ._meta import clean, job_description, job_title_tag, normalize_city
from ._render import format_salary, render_page, site_nav_html

router = APIRouter()


@router.api_route(
    "/api/og/home",
    methods=["GET", "HEAD"],
    response_class=HTMLResponse,
    include_in_schema=False,
)
async def og_home(
    session: AsyncSession = Depends(get_session),
) -> HTMLResponse:
    """Server-rendered landing page for crawlers."""
    site_url = settings.frontend_base_url
    title = HOME_TITLE

    featured = await list_featured_published_jobs(session, limit=6)

    body_html = home_body_html(site_url, featured) + hub_links_html(
        site_url, await category_counts(session)
    )

    return render_page(
        title=title,
        description=HOME_DESCRIPTION,
        canonical=f"{site_url}/",
        og_type="website",
        body_html=body_html,
        graph=jsonld.site(site_url),
    )


@router.api_route(
    "/api/og/jobs",
    methods=["GET", "HEAD"],
    response_class=HTMLResponse,
    include_in_schema=False,
)
async def og_jobs_index(
    session: AsyncSession = Depends(get_session),
) -> HTMLResponse:
    """Server-rendered job board for crawlers."""
    site_url = settings.frontend_base_url
    title = JOBS_TITLE

    jobs = await list_featured_published_jobs(session, limit=JOBS_INDEX_LIMIT)

    e = html.escape
    items = []
    for j in jobs:
        salary = format_salary(j.salary_min, j.salary_max)
        salary_html = f"      <span>{e(salary)}</span>\n" if salary else ""
        items.append(
            f'    <li>\n      <a href="{e(site_url)}/jobs/{j.id}">'
            f"<strong>{e(j.title.strip())}</strong></a>\n"
            f"      <span>{e(normalize_city(j.location))}</span>\n"
            f"{salary_html}"
            f"    </li>\n"
        )
    list_html = "".join(items) or "    <li>אין כרגע משרות פתוחות.</li>\n"

    body_html = (
        f"<header>\n  <h1>{e(JOBS_HEADLINE)}</h1>\n"
        f"  <p>{e(JOBS_DESCRIPTION)}</p>\n</header>\n"
        f"{site_nav_html(site_url)}"
        f'<section aria-label="רשימת משרות">\n'
        f"  <ul>\n{list_html}  </ul>\n"
        f"</section>\n"
        f"{hub_links_html(site_url, await category_counts(session))}"
    )

    graph: list[dict] = [
        jsonld.breadcrumb([(SITE_NAME, site_url), (JOBS_HEADLINE, f"{site_url}/jobs")])
    ]
    if jobs:
        graph.append(jsonld.item_list(jobs, site_url))

    return render_page(
        title=title,
        description=JOBS_DESCRIPTION,
        canonical=f"{site_url}/jobs",
        og_type="website",
        body_html=body_html,
        graph=graph,
    )


async def _more_in_category(session: AsyncSession, site_url: str, job: Job) -> str:
    slug = category_slug_for(job.title)
    category = get_category(slug) if slug else None
    if category is None:
        return ""
    siblings = await list_category_jobs(session, category)
    return more_in_category_html(site_url, category, job, siblings)


@router.api_route(
    "/api/og/jobs/{job_id}",
    methods=["GET", "HEAD"],
    response_class=HTMLResponse,
    include_in_schema=False,
)
async def og_job(
    job_id: int,
    session: AsyncSession = Depends(get_session),
) -> HTMLResponse:
    """Server-rendered job-detail page for crawlers.

    nginx routes /jobs/:id here for social scrapers (LinkedIn, WhatsApp, …)
    and search-engine crawlers (Googlebot). Real browsers fall through to
    the SPA.
    """
    job = await get_published_job_orm(job_id, session)
    if job is None:
        raise HTTPException(status_code=404, detail="job_not_found")

    site_url = settings.frontend_base_url
    canonical = f"{site_url}/jobs/{job.id}"
    job_title = clean(job.title)  # admin-entered titles carry stray spaces
    title = job_title_tag(job.title, job.location)
    description = job_description(
        short_description=job.short_description,
        description=job.description,
        location=job.location,
        tags=job.tags,
        salary_min=job.salary_min,
        salary_max=job.salary_max,
    )

    e = html.escape
    salary = format_salary(job.salary_min, job.salary_max)
    requirements_html = "".join(
        f"    <li>{e(req['text'])}</li>\n"
        for req in job.requirements
        if isinstance(req, dict) and req.get("text")
    )
    description_paragraphs = "".join(
        f"  <p>{e(p.strip())}</p>\n" for p in job.description.split("\n\n") if p.strip()
    )

    body_html = (
        f"<header>\n  <h1>{e(job_title)}</h1>\n"
        f"  <p><strong>מיקום:</strong> {e(normalize_city(job.location))}</p>\n"
        + (f"  <p><strong>שכר:</strong> {e(salary)}</p>\n" if salary else "")
        + "</header>\n"
        + site_nav_html(site_url)
        + '<section aria-label="תיאור המשרה">\n  <h2>תיאור המשרה</h2>\n'
        + description_paragraphs
        + "</section>\n"
        + (
            '<section aria-label="דרישות התפקיד">\n  <h2>דרישות התפקיד</h2>\n'
            f"  <ul>\n{requirements_html}  </ul>\n</section>\n"
            if requirements_html
            else ""
        )
        + f'<p><a href="{e(canonical)}/apply">להגיש מועמדות</a></p>\n'
        + await _more_in_category(session, site_url, job)
    )

    graph: list[dict] = [
        jsonld.job_posting(job, site_url),
        jsonld.breadcrumb(
            [
                (SITE_NAME, site_url),
                (JOBS_HEADLINE, f"{site_url}/jobs"),
                (job_title, canonical),
            ]
        ),
    ]

    return render_page(
        title=title,
        description=description,
        canonical=canonical,
        og_type="article",
        body_html=body_html,
        graph=graph,
    )
