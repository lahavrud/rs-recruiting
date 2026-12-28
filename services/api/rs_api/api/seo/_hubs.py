"""Prerender of the job category hubs (/jobs/category/:slug) and their links.

The hub copy and the job-to-hub rule live in
``rs_shared.services.public.job_categories``; the SPA reads the same copy from
``GET /api/public/job-categories/{slug}``, so the two cannot drift.
"""

import html
from collections.abc import Sequence

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import HTMLResponse
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.core.infrastructure.config import settings
from rs_shared.core.infrastructure.database import get_session
from rs_shared.models import Job
from rs_shared.services.public.job_categories import (
    CATEGORIES,
    JobCategory,
    category_counts,
    get_category,
    list_category_jobs,
    seo_description,
)

from . import _jsonld as jsonld
from ._articles import get_article
from ._content import (
    HUB_ALL_JOBS_LINK,
    HUB_ARTICLES_TITLE,
    HUB_EMPTY_NOTICE,
    HUB_FEATURED_BADGE,
    HUB_MORE_IN_CATEGORY,
    HUBS_LINKS_TITLE,
    JOBS_HEADLINE,
    SITE_NAME,
)
from ._meta import normalize_city
from ._render import format_salary, render_page, site_nav_html

router = APIRouter()

MORE_JOBS_LIMIT = 3


def hub_path(slug: str) -> str:
    return f"/jobs/category/{slug}"


def hub_links_html(site_url: str, counts: dict[str, int]) -> str:
    """Links to the hubs that have open jobs (an empty hub is not advertised)."""
    e = html.escape
    items = "".join(
        f'    <li><a href="{e(site_url)}{hub_path(c.slug)}">{e(c.name)}</a></li>\n'
        for c in CATEGORIES
        if counts.get(c.slug)
    )
    if not items:
        return ""
    return (
        f'<section aria-label="{e(HUBS_LINKS_TITLE)}">\n'
        f"  <h2>{e(HUBS_LINKS_TITLE)}</h2>\n  <ul>\n{items}  </ul>\n</section>\n"
    )


def more_in_category_html(
    site_url: str, category: JobCategory, job: Job, siblings: Sequence[Job]
) -> str:
    """ "More jobs in this category" on a job page: the hub link plus a few jobs."""
    e = html.escape
    others = [j for j in siblings if j.id != job.id][:MORE_JOBS_LIMIT]
    items = "".join(
        f'    <li><a href="{e(site_url)}/jobs/{j.id}">{e(j.title.strip())}</a></li>\n'
        for j in others
    )
    return (
        f'<section aria-label="{e(HUB_MORE_IN_CATEGORY)}">\n'
        f"  <h2>{e(HUB_MORE_IN_CATEGORY)}: {e(category.name)}</h2>\n"
        + (f"  <ul>\n{items}  </ul>\n" if items else "")
        + f'  <p><a href="{e(site_url)}{hub_path(category.slug)}">'
        f"{e(category.h1)}</a></p>\n</section>\n"
    )


def _job_item(site_url: str, j: Job) -> str:
    e = html.escape
    salary = format_salary(j.salary_min, j.salary_max)
    badge = f"      <em>{e(HUB_FEATURED_BADGE)}</em>\n" if j.is_featured else ""
    return (
        f'    <li>\n      <a href="{e(site_url)}/jobs/{j.id}">'
        f"<strong>{e(j.title.strip())}</strong></a>\n{badge}"
        f"      <span>{e(normalize_city(j.location))}</span>\n"
        + (f"      <span>{e(salary)}</span>\n" if salary else "")
        + "    </li>\n"
    )


@router.api_route(
    "/api/og/jobs/category/{slug}",
    methods=["GET", "HEAD"],
    response_class=HTMLResponse,
    include_in_schema=False,
)
async def og_job_category(
    slug: str, session: AsyncSession = Depends(get_session)
) -> HTMLResponse:
    """Server-rendered hub. Unknown slug: 404. Empty hub: 200, noindex."""
    category = get_category(slug)
    if category is None:
        raise HTTPException(status_code=404, detail="category_not_found")

    site_url = settings.frontend_base_url
    e = html.escape
    canonical = f"{site_url}{hub_path(slug)}"
    jobs = await list_category_jobs(session, category)

    jobs_html = (
        f"  <ul>\n{''.join(_job_item(site_url, j) for j in jobs)}  </ul>\n"
        if jobs
        else f"  <p>{e(HUB_EMPTY_NOTICE)}</p>\n"
    )
    articles = [a for s in category.article_slugs if (a := get_article(s))]
    articles_html = (
        f'<section aria-label="{e(HUB_ARTICLES_TITLE)}">\n'
        f"  <h2>{e(HUB_ARTICLES_TITLE)}</h2>\n  <ul>\n"
        + "".join(
            f'    <li><a href="{e(site_url)}/articles/{e(a.slug)}">'
            f"{e(a.seo_title or a.title)}</a></li>\n"
            for a in articles
        )
        + "  </ul>\n</section>\n"
        if articles
        else ""
    )
    body_html = (
        f"<header>\n  <h1>{e(category.h1)}</h1>\n  <p>{e(category.intro)}</p>\n"
        "</header>\n"
        f"{site_nav_html(site_url)}"
        f'<section aria-label="{e(category.name)}">\n{jobs_html}</section>\n'
        f"{articles_html}"
        f'<p><a href="{e(site_url)}/jobs">{e(HUB_ALL_JOBS_LINK)}</a></p>\n'
    )
    graph: list[dict] = [
        jsonld.breadcrumb(
            [
                (SITE_NAME, site_url),
                (JOBS_HEADLINE, f"{site_url}/jobs"),
                (category.name, canonical),
            ]
        )
    ]
    if jobs:
        graph.append(
            jsonld.item_list(jobs, site_url, name=category.name, path=hub_path(slug))
        )
    return render_page(
        title=category.seo_title,
        description=seo_description(category, len(jobs)),
        canonical=canonical,
        og_type="website",
        body_html=body_html,
        graph=graph,
        noindex=not jobs,
    )


__all__ = ["category_counts", "hub_links_html", "more_in_category_html", "router"]
