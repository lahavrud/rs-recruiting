"""JSON-LD builders for the SEO prerender endpoints.

All builders return plain dicts (no @context). Use ``encode_jsonld_graph``
from ``_render`` to wrap them in a single ``schema.org`` @graph for embedding
inside a ``<script type="application/ld+json">`` element.
"""

import html
from collections.abc import Sequence
from typing import Any

from rs_shared.models import Job

from ._articles import AUTHOR, Article
from ._content import (
    CONTACT_EMAIL,
    JOBS_HEADLINE,
    ORG_AREA_CITIES,
    ORG_AREA_COUNTRY,
    ORG_DESCRIPTION,
    ORG_LINKEDIN,
    ORG_LOGO_PATH,
    SITE_NAME,
)
from ._meta import clean, normalize_city


def description_html(job: Job) -> str:
    """Render description + requirements as HTML for JSON-LD.

    Google's JobPosting spec requires ``description`` to be HTML so paragraphs
    and bullet lists render in the rich result. Plain text with `\\n` does not.
    """
    parts: list[str] = []
    for paragraph in job.description.split("\n\n"):
        text = paragraph.strip()
        if text:
            parts.append(f"<p>{html.escape(text)}</p>")
    items = [
        f"<li>{html.escape(req['text'])}</li>"
        for req in job.requirements
        if isinstance(req, dict) and req.get("text")
    ]
    if items:
        parts.append("<ul>" + "".join(items) + "</ul>")
    return "".join(parts)


def job_posting(job: Job, site_url: str) -> dict:
    # No validThrough: the Job model has no planned end date, and Google says
    # to omit the property when the expiry is unknown. An invented one marked
    # still-open jobs as expired. Closed jobs 404 for crawlers instead.
    date_posted = job.published_at or job.created_at
    posting: dict[str, Any] = {
        "@type": "JobPosting",
        "title": clean(job.title),
        "description": description_html(job),
        "datePosted": date_posted.isoformat(),
        "employmentType": "FULL_TIME",
        "directApply": True,
        "identifier": {
            "@type": "PropertyValue",
            "name": SITE_NAME,
            "value": str(job.id),
        },
        "url": f"{site_url}/jobs/{job.id}",
        "hiringOrganization": {
            "@type": "Organization",
            "name": SITE_NAME,
            "sameAs": site_url,
        },
        "jobLocation": {
            "@type": "Place",
            "address": {
                "@type": "PostalAddress",
                "addressLocality": normalize_city(job.location),
                "addressCountry": "IL",
            },
        },
    }
    if job.salary_min and job.salary_max:
        posting["baseSalary"] = {
            "@type": "MonetaryAmount",
            "currency": "ILS",
            "value": {
                "@type": "QuantitativeValue",
                "minValue": job.salary_min,
                "maxValue": job.salary_max,
                "unitText": "MONTH",
            },
        }
    return posting


def site(site_url: str) -> list[dict]:
    """The one Organization + EmploymentAgency + WebSite graph, on every page.

    Mirrors frontend/src/components/ui/seoSchemas.ts. Every page that declares
    the organization uses this same entity (one ``@id``), so Google sees a
    single brand. No address and no phone: the office is at home and the site
    publishes no phone number; ``areaServed`` says where the work is.
    """
    return [
        {
            "@type": ["Organization", "EmploymentAgency"],
            "@id": f"{site_url}/#organization",
            "name": SITE_NAME,
            "url": site_url,
            "logo": {
                "@type": "ImageObject",
                "url": f"{site_url}{ORG_LOGO_PATH}",
                "width": 512,
                "height": 512,
            },
            "sameAs": [ORG_LINKEDIN],
            "description": ORG_DESCRIPTION,
            "areaServed": [
                {"@type": "Country", "name": ORG_AREA_COUNTRY},
                *({"@type": "City", "name": c} for c in ORG_AREA_CITIES),
            ],
            "knowsAbout": [
                "ניהול נכסים",
                "אחזקת מבנים",
                "תפעול מבנים",
                "כספים ורכש בנדל״ן",
                "גיוס עובדים",
                "השמה",
            ],
            "contactPoint": {
                "@type": "ContactPoint",
                "email": CONTACT_EMAIL,
                "contactType": "כוח אדם וגיוס",
                "areaServed": "IL",
                "availableLanguage": "Hebrew",
            },
        },
        {
            "@type": "WebSite",
            "@id": f"{site_url}/#website",
            "url": site_url,
            "name": SITE_NAME,
            "inLanguage": "he-IL",
            "publisher": {"@id": f"{site_url}/#organization"},
        },
    ]


def breadcrumb(items: Sequence[tuple[str, str]]) -> dict:
    return {
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "name": name, "item": url}
            for i, (name, url) in enumerate(items)
        ],
    }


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


def item_list(
    jobs: list[Job],
    site_url: str,
    *,
    name: str = JOBS_HEADLINE,
    path: str = "/jobs",
) -> dict:
    return {
        "@type": "ItemList",
        "name": name,
        "url": f"{site_url}{path}",
        "numberOfItems": len(jobs),
        "itemListElement": [
            {
                "@type": "ListItem",
                "position": i + 1,
                "name": j.title.strip(),
                "url": f"{site_url}/jobs/{j.id}",
            }
            for i, j in enumerate(jobs[:10])
        ],
    }
