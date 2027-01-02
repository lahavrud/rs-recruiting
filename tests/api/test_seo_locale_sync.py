"""The prerender's Hebrew copy must equal the SPA's locale strings.

Reads frontend/ on purpose, and must fail (never skip) if a file is missing:
a skipped drift check is a silent one.
"""

import json
from pathlib import Path

import pytest

from rs_api.api.seo import _content as c

_LOCALES = Path(__file__).parents[2] / "frontend/src/locales/he"


def _load(name: str) -> dict:
    return json.loads((_LOCALES / f"{name}.json").read_text(encoding="utf-8"))


_LANDING = _load("landing")
_NAV = _load("nav")
_SEO = _load("seo")
_JOBS = _load("publicJobs")


def _landing(path: str) -> str:
    node = _LANDING
    for part in path.split("."):
        node = node[part]
    return node


# (landing.json key path, _content constant or tuple index)
_LANDING_SCALARS = {
    "hero.eyebrow": c.HOME_EYEBROW,
    "hero.allJobs": c.HOME_ALL_JOBS,
    "hero.companiesPrompt": c.HOME_EMPLOYERS_PROMPT,
    "hero.companiesLink": c.HOME_EMPLOYERS_LINK,
    "sectors.eyebrow": c.HOME_SECTORS_EYEBROW,
    "sectors.title": c.HOME_SECTORS_TITLE,
    "featuredJobs.title": c.HOME_FEATURED_TITLE,
    "featuredJobs.subtitle": c.HOME_FEATURED_SUBTITLE,
    "featuredJobs.viewAll": c.HOME_FEATURED_VIEW_ALL,
    "closing.title": c.HOME_CLOSING_TITLE,
    "closing.subtitle": c.HOME_CLOSING_SUBTITLE,
    "closing.companiesNote": c.HOME_CLOSING_COMPANIES_NOTE,
    "closing.companiesLink": c.HOME_CLOSING_COMPANIES_LINK,
    "footer.copyright": c.FOOTER_COPYRIGHT,
}

_LANDING_TUPLES = {
    "HOME_STATEMENT": (
        c.HOME_STATEMENT,
        ["hero.statementLine1", "hero.statementLine2", "hero.statementKicker"],
    ),
    "HOME_TAGLINE": (c.HOME_TAGLINE, ["hero.tagline", "hero.taglineMore"]),
}

# nav.json key -> _content constant
_NAV_KEYS = {
    "jobs": c.NAV_JOBS,
    "articles": c.NAV_ARTICLES,
    "about": c.NAV_ABOUT,
    "contact": c.NAV_CONTACT,
    "privacy-policy": c.NAV_PRIVACY,
    "terms": c.NAV_TERMS,
}


@pytest.mark.parametrize(("key", "value"), _LANDING_SCALARS.items())
def test_landing_scalar_matches_locale(key: str, value: str):
    assert value == _landing(key)


@pytest.mark.parametrize("name", _LANDING_TUPLES)
def test_landing_tuple_matches_locale(name: str):
    value, keys = _LANDING_TUPLES[name]
    assert list(value) == [_landing(k) for k in keys]


def test_home_sectors_match_locale():
    expected = tuple(
        (_landing(f"sectors.s{i}Title"), _landing(f"sectors.s{i}Sub"))
        for i in (1, 2, 3)
    )
    assert c.HOME_SECTORS == expected


def test_home_headline_matches_locale_seo_h1():
    # landing.seo.h1 is "<HOME_HEADLINE> - RS Recruiting".
    assert _landing("seo.h1") == f"{c.HOME_HEADLINE} - {c.SITE_NAME}"


@pytest.mark.parametrize(("key", "value"), _NAV_KEYS.items())
def test_nav_label_matches_locale(key: str, value: str):
    assert value == _NAV[key]


# seo.json (the page titles, descriptions, job templates and organization copy).
_SEO_SCALARS = {
    "home.title": c.HOME_TITLE,
    "home.description": c.HOME_DESCRIPTION,
    "jobs.title": c.JOBS_TITLE,
    "jobs.description": c.JOBS_DESCRIPTION,
    "about.title": c.ABOUT_TITLE,
    "about.description": c.ABOUT_DESCRIPTION,
    "contact.title": c.CONTACT_TITLE,
    "contact.description": c.CONTACT_DESCRIPTION,
    "articles.title": c.ARTICLES_TITLE,
    "articles.description": c.ARTICLES_DESCRIPTION,
    "job.title": c.JOB_TITLE_TEMPLATE,
    "job.titleCity": c.JOB_TITLE_CITY_TEMPLATE,
    "job.salary": c.JOB_SALARY_TEMPLATE,
    "job.cta": c.JOB_CTA,
    "article.byline": c.ARTICLE_BYLINE_TEMPLATE,
    "org.description": c.ORG_DESCRIPTION,
    "org.linkedin": c.ORG_LINKEDIN,
    "org.areaServed": c.ORG_AREA_COUNTRY,
}


@pytest.mark.parametrize(("key", "value"), _SEO_SCALARS.items())
def test_seo_scalar_matches_locale(key: str, value: str):
    node = _SEO
    for part in key.split("."):
        node = node[part]
    assert value == node


def test_org_cities_match_locale():
    assert list(c.ORG_AREA_CITIES) == _SEO["org"]["cities"]


_HUB_KEYS = {
    "hub.linksTitle": c.HUBS_LINKS_TITLE,
    "hub.empty": c.HUB_EMPTY_NOTICE,
    "hub.allJobs": c.HUB_ALL_JOBS_LINK,
    "hub.articlesTitle": c.HUB_ARTICLES_TITLE,
    "hub.moreInCategory": c.HUB_MORE_IN_CATEGORY,
    "hub.breadcrumbJobs": c.HUB_JOBS_CRUMB,
    "board.featured": c.HUB_FEATURED_BADGE,
}


@pytest.mark.parametrize(("key", "value"), _HUB_KEYS.items())
def test_hub_copy_matches_locale(key: str, value: str):
    node = _JOBS
    for part in key.split("."):
        node = node[part]
    assert value == node
