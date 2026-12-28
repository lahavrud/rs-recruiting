"""Job category hubs (`/jobs/category/:slug`): which jobs belong to which hub.

Jobs carry no category column, and their tags are free text (cities, perks), so
the hub is derived from the job title by a fixed keyword rule. It is
deterministic, first match wins, and finance is tried before maintenance so a
title that names both ("מנהל כספים ותפעול") lands with finance. A job that
matches nothing is in no hub; it is still on /jobs.

The slugs are public URLs (sitemap, links, the infra edge allowlist): keep them
stable. The copy is Hebrew, plural/impersonal, and claims nothing it can't back
(no numbers, no client names: hiring companies stay confidential).
"""

import re
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from rs_shared.enums import JobStatus
from rs_shared.models import Job

# A Hebrew keyword at the start of a word, optionally behind a one-letter
# prefix (ל/ב/ה/ו/ש): "לחברת", "הכספים". Never in the middle ("מחשב").
_HE = r"(?<![א-ת])[ולבהש]?"


def _rule(he: tuple[str, ...], en: tuple[str, ...]) -> re.Pattern[str]:
    hebrew = f"{_HE}(?:{'|'.join(he)})"
    latin = rf"\b(?:{'|'.join(en)})"
    return re.compile(f"{hebrew}|{latin}", re.IGNORECASE)


@dataclass(frozen=True)
class JobCategory:
    slug: str
    name: str
    h1: str
    intro: str
    seo_title: str
    seo_description: str  # `{count_sentence}` is filled with the open-jobs count
    article_slugs: tuple[str, ...]
    rule: re.Pattern[str]


CATEGORIES: tuple[JobCategory, ...] = (
    # Finance first: see the module docstring.
    JobCategory(
        slug="ksafim-verechesh-nadlan",
        name="כספים ורכש בנדל״ן",
        h1="דרושים כספים ורכש בחברות נדל״ן",
        intro=(
            "משרות כספים ורכש בחברות נדל״ן וניהול נכסים: חשבים, מנהלי כספים, "
            "מנהלי חשבונות, כלכלנים, חשבי שכר ומנהלי רכש. אנחנו מגייסים "
            "לתפקידים האלה בליווי אישי, ושמות החברות המגייסות נשארים חסויים."
        ),
        seo_title="דרושים כספים בנדל״ן: חשב, מנהל כספים, כלכלן | RS Recruiting",
        seo_description=(
            "משרות כספים ורכש בחברות נדל״ן וניהול נכסים: חשבים, מנהלי כספים, "
            "כלכלנים, מנהלי חשבונות ורכש.{count_sentence}"
        ),
        article_slugs=(
            "sachar-nihul-nechasim-2026",
            "masslul-kariera-nihul-nechasim",
            "madrich-raayon-nihul-nechasim",
        ),
        rule=_rule(
            ("כספים", "חשב", "כלכלן", "רכש", "הנהלת חשבונות"),
            (
                "finance",
                "financial",
                "controller",
                "accountant",
                "bookkeep",
                "payroll",
                "procurement",
                "purchasing",
                "economist",
            ),
        ),
    ),
    JobCategory(
        slug="nihul-veachzakat-mivnim",
        name="אחזקה ותפעול נכסים",
        h1="דרושים באחזקת מבנים ותפעול נכסים",
        intro=(
            "משרות באחזקת מבנים ותפעול נכסים: מנהלי אחזקה, חשמלאי אחזקה, "
            "חשמלאים ראשיים, מנהלים טכניים ומנהלי תפעול במגדלי משרדים ובחברות "
            "נדל״ן. אנחנו מגייסים לתפקידים האלה בליווי אישי, ושמות החברות "
            "המגייסות נשארים חסויים."
        ),
        seo_title="דרושים מנהל אחזקה, חשמלאי אחזקה ומנהל טכני | RS Recruiting",
        seo_description=(
            "משרות אחזקת מבנים ומגדלי משרדים: מנהלי אחזקה, חשמלאים ראשיים, "
            "מנהלים טכניים ותפעול נכסים.{count_sentence}"
        ),
        article_slugs=(
            "mah-ze-nihul-mabnim",
            "property-vs-facility-manager",
            "sachar-nihul-nechasim-2026",
        ),
        rule=_rule(
            ("אחזק", "תחזוק", "חשמלאי", "טכני", "טכנאי", "תפעול", "נכסים", "מבנ"),
            ("facilit", "maintenance", "technical", "operations", "property"),
        ),
    ),
)

_BY_SLUG = {c.slug: c for c in CATEGORIES}


def get_category(slug: str) -> JobCategory | None:
    return _BY_SLUG.get(slug)


def category_slug_for(title: str) -> str | None:
    """The hub a job with this title belongs to, or None."""
    for category in CATEGORIES:
        if category.rule.search(title):
            return category.slug
    return None


def count_sentence(count: int) -> str:
    """The " N משרות פתוחות, עם טווחי שכר." tail of the description (empty at 0)."""
    if count <= 0:
        return ""
    opened = "משרה פתוחה אחת" if count == 1 else f"{count} משרות פתוחות"
    return f" {opened}, עם טווחי שכר."


def seo_description(category: JobCategory, count: int) -> str:
    return category.seo_description.format(count_sentence=count_sentence(count))


async def list_category_jobs(session: AsyncSession, category: JobCategory) -> list[Job]:
    """Published jobs of a hub, featured first then newest (the /jobs order)."""
    result = await session.execute(
        select(Job)
        .where(Job.status == JobStatus.PUBLISHED)  # pyright: ignore[reportArgumentType]
        .order_by(Job.is_featured.desc(), Job.created_at.desc())  # pyright: ignore[reportAttributeAccessIssue]
    )
    return [j for j in result.scalars() if category_slug_for(j.title) == category.slug]


async def category_counts(session: AsyncSession) -> dict[str, int]:
    """Open jobs per hub slug (every hub present, zero included)."""
    counts = {c.slug: 0 for c in CATEGORIES}
    titles = (
        await session.execute(
            select(Job.title).where(Job.status == JobStatus.PUBLISHED)  # pyright: ignore[reportArgumentType]
        )
    ).scalars()
    for title in titles:
        slug = category_slug_for(title)
        if slug:
            counts[slug] += 1
    return counts
