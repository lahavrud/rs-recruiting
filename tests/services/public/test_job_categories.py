"""The job-to-hub rule and the hub queries."""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import JobStatus
from rs_shared.models import CompanyProfile
from rs_shared.services.public.job_categories import (
    CATEGORIES,
    category_counts,
    category_slug_for,
    count_sentence,
    get_category,
    list_category_jobs,
    seo_description,
)

MAINT = "nihul-veachzakat-mivnim"
FIN = "ksafim-verechesh-nadlan"

# The 13 titles that were live on 2026-12-27 and the hub each belongs to
# (research: 7 maintenance, 6 finance).
LIVE_TITLES = [
    ("כלכלן/ית בקרה, תהליכים ואוטומציה עסקית ", FIN),
    ("מנהל.ת רכש / Procurement Director", FIN),
    ("מנהל/ת כספים ליחידה עסקית ", FIN),
    ("מנהל/ת טכני/ת (Technical Facilities Manager) לחברת הייטק גדולה ", MAINT),
    ('חשב ליחידה עסקית בחברת ניהול נדל"ן בינלאומית', FIN),
    ('מנהל/ת חשבונות לחברת נדל"ן מניב', FIN),
    ("חשב/ת שכר", FIN),
    ('מנהל תפעול (כפיפות למנכ"ל)', MAINT),
    ("מנהל אחזקה ", MAINT),
    (" מנהל אחזקה Maintenance Manager", MAINT),
    ("חשמלאי ראשי ", MAINT),
    ("חשמלאי אחזקה ", MAINT),
    ("חשמלאי אחזקה לחברת הייטק ", MAINT),
]


@pytest.mark.parametrize(("title", "slug"), LIVE_TITLES)
def test_live_titles_land_in_the_right_hub(title: str, slug: str):
    assert category_slug_for(title) == slug


def test_finance_wins_over_maintenance_and_unrelated_titles_have_no_hub():
    assert category_slug_for("מנהל כספים ותפעול") == FIN
    assert category_slug_for("מנהל פעילות ניקיון") is None
    assert category_slug_for("טכנאי בקרת כניסה") == MAINT  # "טכנאי"
    # "חשב" inside a word ("מחשב") is not the finance keyword.
    assert category_slug_for("מפתח מחשבים") is None


@pytest.mark.parametrize(
    ("title", "slug"),
    [
        ("מנהל מבנים", MAINT),
        ("ניהול מבנים מסחריים", MAINT),
        ("מנהלת מבנה", MAINT),
        ("תפעול נכסים", MAINT),
        ("מנהל תפעול", MAINT),
        ("Property Manager", MAINT),
        ("CFO", FIN),
        ("החשב הכללי", FIN),
        ("Financial Controller", FIN),
    ],
)
def test_keywords_in_property_and_finance_contexts(title: str, slug: str):
    assert category_slug_for(title) == slug


@pytest.mark.parametrize(
    "title",
    [
        "יועץ מבנה ארגוני",  # org structure, not a building
        "מהנדס/ת מבנים",  # structural engineer
        "IT Technical Support",
        "Operations Analyst",
        "אנליסט תפעול",
        "לחשב עלויות",  # the verb "to calculate"
        "מפתח מחשבים",
    ],
)
def test_generic_titles_have_no_hub(title: str):
    assert category_slug_for(title) is None


def test_every_hub_has_distinct_slug_and_known_articles():
    from rs_api.api.seo._articles import get_article

    assert len({c.slug for c in CATEGORIES}) == len(CATEGORIES)
    for c in CATEGORIES:
        assert all(get_article(a) for a in c.article_slugs)
        # Finance has no matching article yet: none beats unrelated ones.
        assert c.slug != FIN or c.article_slugs == ()
        assert len(c.seo_title) <= 60


def test_description_counts_and_singular():
    assert count_sentence(0) == ""
    assert count_sentence(1) == " משרה פתוחה אחת, עם טווחי שכר."
    assert count_sentence(7).startswith(" 7 משרות פתוחות")
    assert count_sentence(2, with_salary=False) == " 2 משרות פתוחות."


def test_description_claims_salary_ranges_only_when_a_job_has_one(make_job):
    cat = get_category(MAINT)
    assert cat is not None
    with_range = make_job(1, salary_min=10, salary_max=20)
    no_range = make_job(1, salary_min=0, salary_max=0)
    assert "עם טווחי שכר" in seo_description(cat, [with_range, no_range])
    assert "עם טווחי שכר" not in seo_description(cat, [no_range])
    assert "7 משרות" in seo_description(cat, [with_range] * 7)
    assert "{" not in seo_description(cat, [])


@pytest.mark.asyncio
async def test_hub_lists_published_jobs_featured_first(
    session: AsyncSession, company_with_user: CompanyProfile, make_job
):
    cid = company_with_user.id
    session.add_all(
        [
            make_job(cid, JobStatus.PUBLISHED, title="חשמלאי אחזקה"),
            make_job(cid, JobStatus.PUBLISHED, title="מנהל אחזקה", is_featured=True),
            make_job(cid, JobStatus.PUBLISHED, title="חשב/ת שכר"),
            make_job(cid, JobStatus.CLOSED, title="מנהל אחזקה סגור"),
            make_job(cid, JobStatus.PUBLISHED, title="מנהל פעילות ניקיון"),
        ]
    )
    await session.commit()

    cat = get_category(MAINT)
    assert cat is not None
    titles = [j.title for j in await list_category_jobs(session, cat)]
    assert titles == ["מנהל אחזקה", "חשמלאי אחזקה"]
    assert await category_counts(session) == {FIN: 1, MAINT: 2}
