"""Title and meta-description builders for the prerendered pages.

The SPA has the same logic in frontend/src/utils/seoMeta.ts. Both read their
templates from frontend/src/locales/he/seo.json (the backend copy is in
``_content.py``, checked by tests/api/test_seo_locale_sync.py) and both are
tested against frontend/src/utils/seoMeta.cases.json, so a title is the same
whether Googlebot gets the prerender or a browser gets the SPA.
"""

import html
import re
from collections.abc import Sequence

from ._articles import AUTHOR
from ._content import (
    ARTICLE_BYLINE_TEMPLATE,
    JOB_CTA,
    JOB_SALARY_TEMPLATE,
    JOB_TITLE_CITY_TEMPLATE,
    JOB_TITLE_TEMPLATE,
    SITE_NAME,
)

SUFFIX = f" | {SITE_NAME}"
TITLE_MAX = 60
DESC_MAX = 155
_MIN_TITLE_KEEP = 15
_MIN_SHORT_KEEP = 40
_FALLBACK_SHORT_LEN = 90
_MAX_TAGS = 2
_MIN_TAG_LEN = 4

_HYPHEN_IN_WORD = re.compile(r"(?<=\S)[-־–](?=\S)")
_DEFINITE_REGIONS = frozenset(
    {
        "השרון",
        "הגליל",
        "הנגב",
        "הכרמל",
        "הערבה",
        "השפלה",
        "הגולן",
        "המרכז",
        "הצפון",
        "הדרום",
        "השומרון",
        "הקריות",
        "העמקים",
        "הבקעה",
        "העמק",
    }
)
_HEBREW_START = re.compile(r"^[א-ת]")


def clean(s: str | None) -> str:
    """Collapse tabs, newlines and runs of spaces."""
    return " ".join((s or "").split())


def normalize_city(raw: str | None) -> str:
    """One spelling per city, at render time only ("בני-ברק " -> "בני ברק")."""
    return _HYPHEN_IN_WORD.sub(" ", clean(raw))


def _shorten(text: str, limit: int) -> str:
    if len(text) <= limit:
        return text
    cut = text[: limit - 1]
    sp = cut.rfind(" ")
    cut = cut[:sp] if sp > limit / 2 else cut
    # Never cut inside parentheses: drop the unclosed "(" and what follows it.
    opened = cut.rfind("(")
    if opened > 0 and opened > cut.rfind(")"):
        cut = cut[:opened]
    return re.sub(r"[\s,.:;-]+$", "", cut) + "…"


def _shorten_role(text: str, room: int) -> str:
    """Shorten a role name for the title tag.

    A name with a closed "(English name)" is cut right after the ")" when that
    fits, so the English role is kept; otherwise it is cut at a word and gets an
    ellipsis.
    """
    if len(text) <= room:
        return text
    end = -1
    for m in re.finditer(r"\([^()]*\)", text):
        if m.end() <= room:
            end = m.end()
    return text[:end] if end > 0 else _shorten(text, room)


def _fill(template: str, **values: str) -> str:
    return re.sub(r"\{\{(\w+)\}\}", lambda m: values.get(m.group(1), ""), template)


def job_title_tag(title: str, location: str | None) -> str:
    """ "דרושים {title} ב{city} | RS Recruiting", cut down to about 60 characters."""
    t = clean(title)
    city = normalize_city(location)
    plain = _fill(JOB_TITLE_TEMPLATE, title=t)
    if not city:
        for cand in (plain + SUFFIX, plain):
            if len(cand) <= TITLE_MAX:
                return cand
        return _shorten(plain, TITLE_MAX)
    # "ב" glues onto a Hebrew city; a Latin one needs "ב-".
    # A region named with the definite article ("השרון") loses its "ה".
    if not _HEBREW_START.match(city):
        city = f"-{city}"
    elif city.split(" ")[0] in _DEFINITE_REGIONS:
        city = city[1:]
    full = _fill(JOB_TITLE_CITY_TEMPLATE, title=t, city=city)
    if len(full) + len(SUFFIX) <= TITLE_MAX:
        return full + SUFFIX
    if len(full) <= TITLE_MAX:
        return full
    # Keep the city (it is the keyword) and shorten the role name instead.
    room = TITLE_MAX - (len(full) - len(t))
    if room >= _MIN_TITLE_KEEP:
        short = _fill(JOB_TITLE_CITY_TEMPLATE, title=_shorten_role(t, room), city=city)
        # The cut may have freed room for the brand.
        return short + SUFFIX if len(short) + len(SUFFIX) <= TITLE_MAX else short
    return _shorten(plain, TITLE_MAX)


def job_description(
    *,
    short_description: str | None,
    description: str | None,
    location: str | None,
    tags: Sequence[str] | None,
    salary_min: int | None,
    salary_max: int | None,
) -> str:
    """ "{short}. {city} · שכר X–Y ₪ · {2 tags}. הגשה מהירה וליווי אישי."."""
    city = normalize_city(location)
    short = clean(short_description) or _shorten(
        clean(description), _FALLBACK_SHORT_LEN
    )
    short = re.sub(r"[.\s]+$", "", short)

    picked: list[str] = []
    for raw in tags or []:
        tag = clean(raw)
        if len(tag) < _MIN_TAG_LEN or normalize_city(tag) == city or tag in picked:
            continue
        picked.append(tag)
        if len(picked) == _MAX_TAGS:
            break
    salary = (
        _fill(JOB_SALARY_TEMPLATE, min=f"{salary_min:,}", max=f"{salary_max:,}")
        if salary_min and salary_max
        else ""
    )
    meta = " · ".join(p for p in (city, salary, ", ".join(picked)) if p)

    def build(s: str, cta: bool) -> str:
        # No period after an ellipsis ("…." reads as a typo).
        dot = "" if s.endswith("…") else "."
        body = f"{s}{dot} {meta}." if meta else f"{s}{dot}"
        return f"{body} {JOB_CTA}" if cta else body

    for cta in (True, False):
        out = build(short, cta)
        if len(out) <= DESC_MAX:
            return out
    room = max(DESC_MAX - len(build("", False)), _MIN_SHORT_KEEP)
    return build(_shorten(short, room), False)


def with_brand(title: str) -> str:
    t = clean(title)
    return t if SITE_NAME in t else t + SUFFIX


def byline_html() -> str:
    """Visible byline, same text as ArticlePage's; optional fields only when set."""
    e = html.escape
    text = e(ARTICLE_BYLINE_TEMPLATE.replace("{{name}}", AUTHOR["name"]))
    if AUTHOR.get("sameAs"):
        text = f'<a href="{e(AUTHOR["sameAs"])}" rel="author noopener">{text}</a>'
    if AUTHOR.get("jobTitle"):
        text += f", {e(AUTHOR['jobTitle'])}"
    out = f"  <p>{text}</p>\n"
    if AUTHOR.get("bio"):
        out += f"  <p>{e(AUTHOR['bio'])}</p>\n"
    return out
