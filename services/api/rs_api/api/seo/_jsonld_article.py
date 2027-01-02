"""Article and author JSON-LD (split out of ``_jsonld`` for the file-size cap)."""

from typing import Any

from ._articles import AUTHOR, Article


def author_person(site_url: str) -> dict:
    """Article author as a Person; empty optional fields are left out.

    Mirrors authorPerson() in frontend/src/components/ui/seoSchemas.ts.
    """
    person: dict[str, Any] = {
        "@type": "Person",
        "name": AUTHOR["name"],
        "url": f"{site_url}/about",
        "worksFor": {"@id": f"{site_url}/#organization"},
    }
    if AUTHOR.get("jobTitle"):
        person["jobTitle"] = AUTHOR["jobTitle"]
    if AUTHOR.get("knowsAbout"):
        person["knowsAbout"] = AUTHOR["knowsAbout"]
    if AUTHOR.get("bio"):
        person["description"] = AUTHOR["bio"]
    if AUTHOR.get("sameAs"):
        person["sameAs"] = [AUTHOR["sameAs"]]
    if AUTHOR.get("image"):
        person["image"] = f"{site_url}{AUTHOR['image']}"
    return person


def article(item: Article, site_url: str) -> dict:
    """Article schema — matches ArticlePage.tsx so SPA + prerender agree."""
    canonical = f"{site_url}/articles/{item.slug}"
    payload: dict[str, Any] = {
        "@type": "Article",
        "headline": item.title,
        "description": item.description,
        "datePublished": item.date,
        "dateModified": item.date,
        "inLanguage": "he-IL",
        "mainEntityOfPage": canonical,
        "author": author_person(site_url),
        "publisher": {"@id": f"{site_url}/#organization"},
    }
    if item.image:
        payload["image"] = f"{site_url}{item.image}"
    if item.keywords:
        payload["keywords"] = item.keywords
    return payload
