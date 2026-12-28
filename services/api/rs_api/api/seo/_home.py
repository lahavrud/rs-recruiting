"""Body HTML for the prerendered home page.

Mirrors the SPA landing page's text (hero, sectors, featured jobs, closing
call to action) so the crawler and the user see the same content. Copy lives
in ``_content.py``.
"""

import html
from collections.abc import Sequence

from rs_shared.models import Job

from ._content import (
    HOME_ALL_JOBS,
    HOME_CLOSING_COMPANIES_LINK,
    HOME_CLOSING_COMPANIES_NOTE,
    HOME_CLOSING_SUBTITLE,
    HOME_CLOSING_TITLE,
    HOME_DESCRIPTION,
    HOME_EMPLOYERS_LINK,
    HOME_EMPLOYERS_PROMPT,
    HOME_EYEBROW,
    HOME_FEATURED_SUBTITLE,
    HOME_FEATURED_TITLE,
    HOME_FEATURED_VIEW_ALL,
    HOME_HEADLINE,
    HOME_SECTORS,
    HOME_SECTORS_EYEBROW,
    HOME_SECTORS_TITLE,
    HOME_STATEMENT,
    HOME_TAGLINE,
)
from ._meta import normalize_city
from ._render import site_nav_html


def home_body_html(site_url: str, featured: Sequence[Job]) -> str:
    e = html.escape
    u = e(site_url)
    jobs_items = "".join(
        f'    <li><a href="{u}/jobs/{j.id}">'
        f"<strong>{e(j.title.strip())}</strong> — "
        f"{e(normalize_city(j.location))}</a></li>\n"
        for j in featured
    )
    sectors = "".join(
        f"    <li>\n      <h3>{e(title)}</h3>\n      <p>{e(roles)}</p>\n    </li>\n"
        for title, roles in HOME_SECTORS
    )
    return (
        f"<header>\n  <p>{e(HOME_EYEBROW)}</p>\n"
        f"  <h1>{e(HOME_HEADLINE)}</h1>\n"
        f"  <p>{e(HOME_DESCRIPTION)}</p>\n"
        f"  <p>{' '.join(e(s) for s in HOME_STATEMENT)}</p>\n"
        f"  <p>{' '.join(e(s) for s in HOME_TAGLINE)}</p>\n"
        f'  <p><a href="{u}/jobs">{e(HOME_ALL_JOBS)}</a></p>\n'
        f'  <p>{e(HOME_EMPLOYERS_PROMPT)} <a href="{u}/contact">'
        f"{e(HOME_EMPLOYERS_LINK)}</a></p>\n"
        "</header>\n"
        f"{site_nav_html(site_url)}"
        f'<section aria-label="{e(HOME_SECTORS_EYEBROW)}">\n'
        f"  <p>{e(HOME_SECTORS_EYEBROW)}</p>\n"
        f"  <h2>{e(HOME_SECTORS_TITLE)}</h2>\n"
        f"  <ul>\n{sectors}  </ul>\n"
        "</section>\n"
        f'<section aria-label="{e(HOME_FEATURED_TITLE)}">\n'
        f"  <h2>{e(HOME_FEATURED_TITLE)}</h2>\n"
        f"  <p>{e(HOME_FEATURED_SUBTITLE)}</p>\n"
        f"  <ul>\n{jobs_items}  </ul>\n"
        f'  <p><a href="{u}/jobs">{e(HOME_FEATURED_VIEW_ALL)}</a></p>\n'
        "</section>\n"
        "<section>\n"
        f"  <h2>{e(HOME_CLOSING_TITLE)}</h2>\n"
        f"  <p>{e(HOME_CLOSING_SUBTITLE)}</p>\n"
        f'  <p><a href="{u}/jobs">{e(HOME_ALL_JOBS)}</a> · '
        f'<a href="{u}/contact">{e(HOME_EMPLOYERS_LINK)}</a></p>\n'
        f"  <p>{e(HOME_CLOSING_COMPANIES_NOTE)} "
        f'<a href="{u}/contact">{e(HOME_CLOSING_COMPANIES_LINK)}</a></p>\n'
        "</section>\n"
    )
