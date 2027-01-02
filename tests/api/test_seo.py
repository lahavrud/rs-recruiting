"""Tests for SEO endpoints: /robots.txt, /sitemap.xml, /api/og/*."""

import re
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient

from rs_shared.core.infrastructure.config import settings
from rs_shared.enums import JobStatus
from rs_shared.models import Job


@pytest.mark.asyncio
async def test_robots_txt(public_client: AsyncClient):
    """robots.txt is accessible to all and contains correct directives."""
    response = await public_client.get("/robots.txt")
    assert response.status_code == 200
    assert "text/plain" in response.headers["content-type"]
    body = response.text
    assert "User-agent: *" in body
    assert "Allow: /" in body
    assert "Sitemap:" in body
    # Authenticated areas and auth flow pages must not be indexed.
    for path in (
        "/admin",
        "/company",
        "/dashboard",
        "/activate",
        "/login",
        "/register",
    ):
        assert f"Disallow: {path}" in body


@pytest.mark.asyncio
async def test_sitemap_xml_empty(public_client: AsyncClient):
    """sitemap.xml returns valid XML even when no jobs are published."""
    response = await public_client.get("/sitemap.xml")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/xml")
    body = response.text
    assert '<?xml version="1.0"' in body
    assert "<urlset" in body
    # Static pages always present
    assert "/jobs" in body
    assert "/about</loc>" in body
    assert "/contact</loc>" in body
    # Articles index + at least one article URL.
    assert "/articles" in body
    assert "/articles/mah-ze-nihul-mabnim" in body


@pytest.mark.asyncio
async def test_sitemap_xml_includes_published_jobs(
    public_client: AsyncClient,
    published_job: Job,
):
    """sitemap.xml lists URLs for published jobs."""
    response = await public_client.get("/sitemap.xml")
    assert response.status_code == 200
    assert f"/jobs/{published_job.id}" in response.text


@pytest.mark.asyncio
async def test_og_job_published_returns_meta_html(
    public_client: AsyncClient,
    published_job: Job,
):
    """OG endpoint returns HTML with per-job <head> for a published job."""
    response = await public_client.get(f"/api/og/jobs/{published_job.id}")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    body = response.text
    assert published_job.title in body
    assert (
        f"<title>דרושים {published_job.title} ב-{published_job.location}</title>"
        in body
    )
    assert 'property="og:title"' in body
    assert 'property="og:type" content="article"' in body
    assert 'property="og:locale" content="he_IL"' in body
    assert f"/jobs/{published_job.id}" in body
    assert "application/ld+json" in body
    assert '"@type": "JobPosting"' in body
    assert '"currency": "ILS"' in body
    # Google-recommended fields for rich-result eligibility. validThrough is
    # deliberately absent: the job has no real end date.
    assert '"validThrough"' not in body
    assert '"datePosted"' in body
    assert '"employmentType": "FULL_TIME"' in body
    assert '"directApply": true' in body
    assert '"identifier"' in body
    # description is HTML-formatted (paragraphs + bullet list).
    assert "\\u003cp\\u003e" in body  # <p> escaped inside <script>
    assert "\\u003cul\\u003e" in body  # <ul> escaped inside <script>
    # BreadcrumbList lives in the same @graph as JobPosting.
    assert '"@type": "BreadcrumbList"' in body
    # Visible body content (for Googlebot indexing, not just <head> scraping).
    assert f"<h1>{published_job.title}</h1>" in body
    assert published_job.location in body
    assert "להגיש מועמדות" in body  # apply link anchor


@pytest.mark.asyncio
async def test_og_home_returns_landing_html(public_client: AsyncClient):
    """/api/og/home returns the landing page prerender with brand JSON-LD."""
    response = await public_client.get("/api/og/home")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    body = response.text
    assert "<h1>גיוס לתפקידי ניהול ותפעול מבנים ונכסים</h1>" in body
    assert 'property="og:type" content="website"' in body
    # Brand schema graph + WebSite type for canonical brand entity.
    assert '"@type": "WebSite"' in body
    assert "EmploymentAgency" in body
    # Landing copy from the SPA (hero, sectors, featured jobs, closing CTA),
    # not just a headline.
    assert "האנשים הנכונים" in body
    assert "אנחנו מגייסים בתחום אחד. לעומק." in body
    assert "ניהול נכסים" in body
    assert "משרות נבחרות" in body
    assert "בואו נמצא את ההתאמה." in body
    assert body.count('<a href="') > 10
    assert len(re.sub(r"<[^>]+>", " ", body.split("<body>")[1])) > 1200


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "path",
    [
        "/api/og/home",
        "/api/og/jobs",
        "/api/og/about",
        "/api/og/contact",
        "/api/og/articles",
    ],
)
async def test_og_pages_link_every_public_section(
    public_client: AsyncClient, path: str
):
    """Nav and footer carry the SPA's links, so no public page is an orphan."""
    body = (await public_client.get(path)).text
    base = settings.frontend_base_url
    for target, label in (
        ("/jobs", "משרות"),
        ("/articles", "מאמרים"),
        ("/about", "אודות"),
        ("/contact", "צרו קשר"),
    ):
        assert f'<a href="{base}{target}">{label}</a>' in body
    footer = body.split("<footer>")[1]
    assert f'<a href="{base}/privacy-policy">מדיניות פרטיות</a>' in footer
    assert f'<a href="{base}/terms">תנאי שימוש</a>' in footer


@pytest.mark.asyncio
async def test_og_jobs_index_empty(public_client: AsyncClient):
    """/api/og/jobs renders an empty board cleanly."""
    response = await public_client.get("/api/og/jobs")
    assert response.status_code == 200
    body = response.text
    assert "<h1>משרות בתחום ניהול ותפעול מבנים</h1>" in body
    assert '"@type": "BreadcrumbList"' in body


@pytest.mark.asyncio
async def test_og_jobs_index_lists_published_jobs(
    public_client: AsyncClient,
    published_job: Job,
):
    """/api/og/jobs surfaces published jobs as visible links + ItemList."""
    response = await public_client.get("/api/og/jobs")
    assert response.status_code == 200
    body = response.text
    assert published_job.title in body
    assert f"/jobs/{published_job.id}" in body
    assert '"@type": "ItemList"' in body


@pytest.mark.asyncio
async def test_og_job_not_found(public_client: AsyncClient):
    """OG endpoint 404s when the job id doesn't exist."""
    response = await public_client.get("/api/og/jobs/999999")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_og_job_unpublished_is_404(
    public_client: AsyncClient,
    pending_job: Job,
):
    """OG endpoint refuses to surface non-PUBLISHED jobs to scrapers."""
    assert pending_job.status == JobStatus.PENDING_APPROVAL
    response = await public_client.get(f"/api/og/jobs/{pending_job.id}")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_og_about_returns_static_html(public_client: AsyncClient):
    """/api/og/about returns the about-page prerender with H1 + breadcrumb."""
    response = await public_client.get("/api/og/about")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    body = response.text
    # Headline copy mirrors he.json `about.hero.*`.
    assert "<h1>גיוס שמרגיש אחרת</h1>" in body
    assert 'property="og:type" content="website"' in body
    # Brand graph + BreadcrumbList for the entity.
    assert "EmploymentAgency" in body
    assert '"@type": "BreadcrumbList"' in body
    # Body content surfaces so Bingbot indexes real text, not just <head>.
    assert "מומחיות ענפית" in body  # value title
    assert "ליווי עד לגיוס" in body  # process step


@pytest.mark.asyncio
async def test_og_contact_returns_static_html(public_client: AsyncClient):
    """/api/og/contact returns the contact-page prerender with email link."""
    response = await public_client.get("/api/og/contact")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    body = response.text
    assert "<h1>נשמח לשמוע מכם</h1>" in body
    assert 'href="mailto:support@rs-recruiting.com"' in body
    assert '"@type": "BreadcrumbList"' in body


@pytest.mark.asyncio
async def test_og_article_returns_rendered_markdown(public_client: AsyncClient):
    """/api/og/articles/<slug> returns the article prerender with H1 + body."""
    response = await public_client.get("/api/og/articles/mah-ze-nihul-mabnim")
    assert response.status_code == 200
    assert "text/html" in response.headers["content-type"]
    body = response.text
    # Title from frontmatter as H1, og:type=article, full Article schema.
    assert "<h1>מה זה ניהול מבנים?" in body
    assert 'property="og:type" content="article"' in body
    assert '"@type": "Article"' in body
    assert '"datePublished": "2026-05-15"' in body
    assert '"@type": "BreadcrumbList"' in body
    # Markdown body renders into real HTML — at least one <h2> and bullets.
    assert "<h2>" in body
    assert "<ul>" in body or "<ol>" in body


@pytest.mark.asyncio
async def test_og_article_not_found(public_client: AsyncClient):
    """Unknown slug returns 404 instead of an empty shell."""
    response = await public_client.get("/api/og/articles/no-such-slug")
    assert response.status_code == 404


@pytest.mark.asyncio
async def test_og_job_escapes_html_in_title(
    public_client: AsyncClient,
    company_profile,
):
    """User-supplied content must be HTML-escaped to prevent injection."""
    from tests.conftest import TestSessionLocal

    async with TestSessionLocal() as s:
        job = Job(
            company_id=company_profile.id,
            title='Position <script>alert("xss")</script>',
            short_description="Short blurb for testing.",
            description="Role with <b>tricky</b> characters & symbols.",
            requirements=[{"text": "n/a"}, {"text": "Req 2"}, {"text": "Req 3"}],
            location="Tel Aviv",
            salary_min=10000,
            salary_max=20000,
            status=JobStatus.PUBLISHED,
        )
        s.add(job)
        await s.commit()
        await s.refresh(job)

    response = await public_client.get(f"/api/og/jobs/{job.id}")
    assert response.status_code == 200
    body = response.text
    # Raw script tag must not appear; ampersand and angles must be escaped.
    assert "<script>alert" not in body
    assert "&lt;script&gt;alert" in body
    assert "&amp;" in body


@pytest.mark.asyncio
async def test_job_posting_date_posted_uses_published_at(
    public_client: AsyncClient, published_job: Job
):
    """datePosted is when the job went live; falls back to created_at."""
    from tests.conftest import TestSessionLocal

    published_at = datetime(2026, 6, 15, 9, 30, tzinfo=UTC)
    async with TestSessionLocal() as session:
        job = await session.get(Job, published_job.id)
        job.created_at = published_at - timedelta(days=30)
        job.published_at = published_at
        session.add(job)
        await session.commit()

    body = (await public_client.get(f"/api/og/jobs/{published_job.id}")).text
    assert '"datePosted": "2026-06-15T09:30:00+00:00"' in body


def test_job_posting_date_posted_falls_back_to_created_at():
    """A job without published_at (the DB stamps it, but be safe) uses created_at."""
    from rs_api.api.seo._jsonld import job_posting

    created = datetime(2026, 5, 1, 8, 0, tzinfo=UTC)
    job = Job(
        id=1,
        company_id=1,
        title="t",
        short_description="s",
        description="d",
        requirements=[],
        location="חיפה",
        salary_min=1,
        salary_max=2,
        created_at=created,
        published_at=None,
    )
    posting = job_posting(job, "https://example.com")
    assert posting["datePosted"] == created.isoformat()
    assert "validThrough" not in posting


@pytest.mark.asyncio
async def test_sitemap_jobs_lastmod_follows_newest_job(
    public_client: AsyncClient, published_job: Job
):
    """/jobs lastmod is the newest job change, not today's date."""
    from tests.conftest import TestSessionLocal

    stamp = datetime(2026, 3, 2, 12, 0, tzinfo=UTC)
    async with TestSessionLocal() as session:
        job = await session.get(Job, published_job.id)
        job.updated_at = stamp
        session.add(job)
        await session.commit()

    body = (await public_client.get("/sitemap.xml")).text
    assert re.search(r"/jobs</loc>\s*<lastmod>2026-03-02</lastmod>", body)


@pytest.mark.asyncio
async def test_sitemap_jobs_lastmod_omitted_without_jobs(public_client: AsyncClient):
    body = (await public_client.get("/sitemap.xml")).text
    assert not re.search(r"/jobs</loc>\s*<lastmod>", body)


@pytest.mark.asyncio
async def test_og_job_trims_title_and_location(
    public_client: AsyncClient, published_job: Job
):
    """Admin-entered stray spaces don't leak into the title, h1 or JSON-LD."""
    from tests.conftest import TestSessionLocal

    async with TestSessionLocal() as session:
        job = await session.get(Job, published_job.id)
        job.title = "חשמלאי אחזקה  "
        job.location = "בני-ברק "
        session.add(job)
        await session.commit()

    body = (await public_client.get(f"/api/og/jobs/{published_job.id}")).text
    assert "<title>דרושים חשמלאי אחזקה בבני ברק | RS Recruiting</title>" in body
    assert "<h1>חשמלאי אחזקה</h1>" in body
    assert "<strong>מיקום:</strong> בני ברק</p>" in body
    assert 'addressLocality": "\\u05d1\\u05e0\\u05d9 \\u05d1\\u05e8\\u05e7"' in body
