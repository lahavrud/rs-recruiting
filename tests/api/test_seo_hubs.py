"""Hub prerender (/api/og/jobs/category/:slug), its links and sitemap entries."""

import pytest
from httpx import AsyncClient

from rs_shared.enums import JobStatus
from rs_shared.models import CompanyProfile, Job

MAINT = "nihul-veachzakat-mivnim"
FIN = "ksafim-verechesh-nadlan"


async def _jobs(company: CompanyProfile, *specs: tuple[str, bool]) -> list[Job]:
    from tests.conftest import TestSessionLocal

    out = []
    async with TestSessionLocal() as s:
        for title, featured in specs:
            job = Job(
                company_id=company.id,
                title=title,
                short_description="תיאור קצר",
                description="תיאור המשרה",
                requirements=[{"text": "א"}, {"text": "ב"}, {"text": "ג"}],
                location="בני-ברק ",
                salary_min=20000,
                salary_max=25000,
                is_featured=featured,
                status=JobStatus.PUBLISHED,
            )
            s.add(job)
            out.append(job)
        await s.commit()
        for j in out:
            await s.refresh(j)
    return out


@pytest.mark.asyncio
async def test_hub_prerender_lists_jobs_with_copy_and_articles(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    jobs = await _jobs(company_profile, ("חשמלאי אחזקה", False), ("מנהל אחזקה", True))
    body = (await public_client.get(f"/api/og/jobs/category/{MAINT}")).text
    assert (
        "<title>דרושים מנהל אחזקה, חשמלאי אחזקה ומנהל טכני | RS Recruiting</title>"
        in body
    )
    assert "<h1>דרושים באחזקת מבנים ותפעול נכסים</h1>" in body
    assert 'rel="canonical" href="' in body and f'/jobs/category/{MAINT}"' in body
    assert 'name="robots"' not in body
    # Featured job first, badge shown, both linked.
    assert body.index("מנהל אחזקה</strong>") < body.index("חשמלאי אחזקה</strong>")
    assert "<em>משרה חמה</em>" in body
    for j in jobs:
        assert f"/jobs/{j.id}" in body
    assert "2 משרות פתוחות" in body
    assert "/articles/mah-ze-nihul-mabnim" in body
    assert '"@type": "ItemList"' in body and "BreadcrumbList" in body


@pytest.mark.asyncio
async def test_empty_hub_is_200_noindex_with_a_way_out(public_client: AsyncClient):
    response = await public_client.get(f"/api/og/jobs/category/{FIN}")
    assert response.status_code == 200
    body = response.text
    assert '<meta name="robots" content="noindex,follow">' in body
    assert "אין כרגע משרות פתוחות בתחום הזה." in body
    assert 'href="' in body and '/jobs">לכל המשרות הפתוחות' in body
    assert "ItemList" not in body


@pytest.mark.asyncio
async def test_unknown_hub_is_404(public_client: AsyncClient):
    assert (await public_client.get("/api/og/jobs/category/nope")).status_code == 404


@pytest.mark.asyncio
async def test_sitemap_lists_only_hubs_with_jobs(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    await _jobs(company_profile, ("מנהל אחזקה", False))
    body = (await public_client.get("/sitemap.xml")).text
    assert f"/jobs/category/{MAINT}</loc>" in body
    assert f"/jobs/category/{FIN}" not in body


@pytest.mark.asyncio
async def test_links_to_hubs_from_home_jobs_and_job_pages(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    maint, fin, _ = await _jobs(
        company_profile,
        ("מנהל אחזקה", True),
        ("חשב/ת שכר", False),
        ("חשמלאי אחזקה", False),
    )
    for path in ("/api/og/home", "/api/og/jobs"):
        body = (await public_client.get(path)).text
        assert f"/jobs/category/{MAINT}" in body
        assert f"/jobs/category/{FIN}" in body
    job_page = (await public_client.get(f"/api/og/jobs/{maint.id}")).text
    assert "משרות נוספות בתחום" in job_page
    assert f"/jobs/category/{MAINT}" in job_page
    assert f'/jobs/{maint.id}">' not in job_page.split("משרות נוספות בתחום")[1]
    assert f"/jobs/{fin.id}" not in job_page.split("משרות נוספות בתחום")[1]


@pytest.mark.asyncio
async def test_job_in_no_hub_has_no_more_jobs_section(
    public_client: AsyncClient, published_job: Job
):
    body = (await public_client.get(f"/api/og/jobs/{published_job.id}")).text
    assert "משרות נוספות בתחום" not in body


@pytest.mark.asyncio
async def test_hub_breadcrumb_uses_a_neutral_jobs_label(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    await _jobs(company_profile, ("חשב/ת שכר", False))
    body = (await public_client.get(f"/api/og/jobs/category/{FIN}")).text
    assert '"name": "\\u05de\\u05e9\\u05e8\\u05d5\\u05ea"' in body
    assert "ניהול ותפעול מבנים" not in body.split("<body>")[0]


@pytest.mark.asyncio
async def test_finance_hub_lists_no_unrelated_articles(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    await _jobs(company_profile, ("חשב/ת שכר", False))
    body = (await public_client.get(f"/api/og/jobs/category/{FIN}")).text
    assert "/articles/" not in body
    assert "מאמרים קשורים" not in body


@pytest.mark.asyncio
async def test_sitemap_hub_lastmod_follows_its_own_jobs(
    public_client: AsyncClient, company_profile: CompanyProfile
):
    from datetime import UTC, datetime

    from tests.conftest import TestSessionLocal

    maint, fin = await _jobs(
        company_profile, ("מנהל אחזקה", False), ("חשב/ת שכר", False)
    )
    async with TestSessionLocal() as s:
        for job_id, stamp in (
            (maint.id, datetime(2026, 3, 1, tzinfo=UTC)),
            (fin.id, datetime(2026, 9, 9, tzinfo=UTC)),
        ):
            row = await s.get(Job, job_id)
            row.updated_at = stamp
            s.add(row)
        await s.commit()
    body = (await public_client.get("/sitemap.xml")).text
    assert f"/jobs/category/{MAINT}</loc>\n  <lastmod>2026-03-01</lastmod>" in body
    assert f"/jobs/category/{FIN}</loc>\n  <lastmod>2026-09-09</lastmod>" in body
