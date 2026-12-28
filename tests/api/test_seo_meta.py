"""Job-page titles/descriptions, the organization entity and the single home title."""

import json
import re
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from httpx import AsyncClient

from rs_api.api.seo import _content as c
from rs_api.api.seo._jsonld import job_posting, site
from rs_api.api.seo._jsonld_article import author_person
from rs_api.api.seo._meta import (
    TITLE_MAX,
    job_description,
    job_title_tag,
    normalize_city,
    with_brand,
)

_FRONTEND = Path(__file__).parents[2] / "frontend"
_CASES = json.loads(
    (_FRONTEND / "src/utils/seoMeta.cases.json").read_text(encoding="utf-8")
)


@pytest.mark.parametrize("case", _CASES, ids=[x["name"] for x in _CASES])
def test_matches_shared_cases(case: dict):
    """frontend/src/utils/seoMeta.test.ts runs the same cases against the SPA."""
    i = case["input"]
    assert job_title_tag(i["title"], i["location"]) == case["title"]
    assert (
        job_description(
            short_description=i.get("short_description"),
            description=i.get("description"),
            location=i["location"],
            tags=i.get("tags"),
            salary_min=i.get("salary_min"),
            salary_max=i.get("salary_max"),
        )
        == case["description"]
    )
    assert len(case["title"]) <= TITLE_MAX


def test_city_spellings_collapse_to_one():
    assert (
        normalize_city("בני-ברק ")
        == normalize_city("בני ברק")
        == normalize_city(" בני  ברק")
        == "בני ברק"
    )


def test_with_brand_appends_once():
    assert with_brand(" שכר ") == "שכר | RS Recruiting"
    assert with_brand("x | RS Recruiting") == "x | RS Recruiting"


def test_salary_only_when_the_job_has_a_range():
    base = {
        "short_description": "תיאור קצר",
        "description": "",
        "location": "חיפה",
        "tags": [],
    }
    with_range = job_description(**base, salary_min=1000, salary_max=2000)
    no_range = job_description(**base, salary_min=1000, salary_max=None)
    assert "שכר 1,000–2,000 ₪" in with_range
    assert "שכר" not in no_range


def test_organization_is_one_entity_without_address_or_phone():
    graph = site("https://rs-recruiting.com")
    org = graph[0]
    assert org["@id"] == "https://rs-recruiting.com/#organization"
    assert org["sameAs"] == [c.ORG_LINKEDIN]
    assert org["logo"]["url"].endswith(".png")
    assert (_FRONTEND / "public" / c.ORG_LOGO_PATH.lstrip("/")).is_file()
    assert {"address", "telephone"}.isdisjoint(org)
    assert "telephone" not in org["contactPoint"]
    names = [a["name"] for a in org["areaServed"]]
    assert names[0] == "ישראל"
    assert "תל אביב" in names
    assert graph[1]["publisher"] == {"@id": org["@id"]}


@pytest.mark.asyncio
@pytest.mark.parametrize("path", ["/api/og/home", "/api/og/about", "/api/og/contact"])
async def test_one_organization_per_page(public_client: AsyncClient, path: str):
    body = (await public_client.get(path)).text
    assert (
        len(re.findall(r'"@type": \["Organization", "EmploymentAgency"\]', body)) == 1
    )
    assert "www.linkedin.com/company/rs-recruiting" in body
    assert "streetAddress" not in body


@pytest.mark.asyncio
async def test_article_title_is_query_first_and_branded(public_client: AsyncClient):
    body = (await public_client.get("/api/og/articles/sachar-nihul-nechasim-2026")).text
    assert (
        "<title>שכר מנהל נכסים 2026: טווחי שכר בניהול נכסים | RS Recruiting</title>"
        in body
    )
    assert "<h1>טווחי שכר בתחום ניהול ותפעול נכסים — מדריך 2026</h1>" in body


@pytest.mark.asyncio
async def test_static_page_titles_are_keyword_first(public_client: AsyncClient):
    for path, title in {
        "/api/og/home": c.HOME_TITLE,
        "/api/og/jobs": c.JOBS_TITLE,
        "/api/og/about": c.ABOUT_TITLE,
        "/api/og/contact": c.CONTACT_TITLE,
        "/api/og/articles": c.ARTICLES_TITLE,
    }.items():
        body = (await public_client.get(path)).text
        assert f"<title>{title}</title>" in body
        assert title.endswith(" | RS Recruiting")
        assert len(title) <= TITLE_MAX


def test_index_html_has_the_home_title_and_description():
    """The SPA shell, the SeoHead and the prerender all say the same thing."""
    shell = (_FRONTEND / "index.html").read_text(encoding="utf-8")
    assert f"<title>{c.HOME_TITLE}</title>" in shell
    assert f'<meta name="description" content="{c.HOME_DESCRIPTION}"' in shell
    assert f'<meta property="og:title" content="{c.HOME_TITLE}"' in shell


@pytest.mark.asyncio
async def test_article_has_byline_and_person_author(
    public_client: AsyncClient,
):
    body = (await public_client.get("/api/og/articles/sachar-nihul-nechasim-2026")).text
    assert "<p>מאת: רוני ר., מייסד RS Recruiting</p>" in body
    ld = json.loads(
        re.search(r'<script type="application/ld\+json">(.*?)</script>', body).group(1)
    )
    art = next(n for n in ld["@graph"] if n["@type"] == "Article")
    assert art["author"]["name"] == "רוני ר."
    assert art["author"]["@type"] == "Person"
    assert art["author"]["worksFor"]["@id"].endswith("/#organization")
    # Empty optional fields render nothing.
    assert art["author"]["jobTitle"] == "מייסד RS Recruiting"
    assert art["author"]["knowsAbout"] == ["ניהול נכסים", "אחזקת מבנים", "גיוס והשמה"]
    assert {"description", "sameAs", "image"}.isdisjoint(art["author"])
    assert any(n.get("@id", "").endswith("/#organization") for n in ld["@graph"])


def test_graph_matches_the_spa_expected_graph():
    """frontend seoSchemas.test.ts asserts the same file against the SPA builders."""
    expected = json.loads(
        (_FRONTEND / "src/components/ui/seoSchemas.expected.json").read_text(
            encoding="utf-8"
        )
    )
    url = "https://rs-recruiting.com"
    assert site(url) == expected["siteGraph"]
    assert author_person(url) == expected["authorPerson"]


def test_index_html_og_description_matches_home():
    shell = (_FRONTEND / "index.html").read_text(encoding="utf-8")
    assert f'<meta property="og:description" content="{c.HOME_DESCRIPTION}"' in shell


def test_job_posting_title_is_cleaned_like_the_spa():
    job = SimpleNamespace(
        id=1,
        title=" חשמלאי   אחזקה ",
        description="x",
        requirements=[],
        published_at=None,
        created_at=datetime(2026, 1, 1),
        location="בני-ברק ",
        salary_min=None,
        salary_max=None,
    )
    assert job_posting(job, "https://x")["title"] == "חשמלאי אחזקה"
