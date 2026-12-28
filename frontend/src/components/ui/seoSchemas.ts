/**
 * The one Organization + WebSite graph, used by every page that declares the
 * organization (home, about). Mirrors `site()` in
 * services/api/rs_api/api/seo/_jsonld.py; tests/api/test_seo_locale_sync.py
 * keeps the copy in locales/he/seo.json (`org.*`) and the backend equal.
 *
 * No address and no phone on purpose: the office is at home and the site
 * publishes no phone number. `areaServed` says where the work is.
 */
import author from "@/content/articles/author.json";
import seo from "@/locales/he/seo.json";

import { SITE_NAME, SITE_URL } from "./SeoHeadUtils";

export const ORGANIZATION_ID = `${SITE_URL}/#organization`;
export const CONTACT_EMAIL = "support@rs-recruiting.com";

export function siteGraph(): object[] {
  return [
    {
      "@type": ["Organization", "EmploymentAgency"],
      "@id": ORGANIZATION_ID,
      name: SITE_NAME,
      url: SITE_URL,
      logo: { "@type": "ImageObject", url: `${SITE_URL}/logo-512.png`, width: 512, height: 512 },
      sameAs: [seo.org.linkedin],
      description: seo.org.description,
      areaServed: [
        { "@type": "Country", name: seo.org.areaServed },
        ...seo.org.cities.map((name) => ({ "@type": "City", name })),
      ],
      knowsAbout: [
        "ניהול נכסים",
        "אחזקת מבנים",
        "תפעול מבנים",
        "כספים ורכש בנדל״ן",
        "גיוס עובדים",
        "השמה",
      ],
      contactPoint: {
        "@type": "ContactPoint",
        email: CONTACT_EMAIL,
        contactType: "כוח אדם וגיוס",
        areaServed: "IL",
        availableLanguage: "Hebrew",
      },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      inLanguage: "he-IL",
      publisher: { "@id": ORGANIZATION_ID },
    },
  ];
}

export const siteSchema = () => ({ "@context": "https://schema.org", "@graph": siteGraph() });

/**
 * The article author (content/articles/author.json, read by the backend too).
 * Only the name is set today; empty optional fields are left out, never
 * invented. Mirrors `author_person()` in _jsonld.py.
 */
export function authorPerson(): object {
  return {
    "@type": "Person",
    name: author.name,
    url: `${SITE_URL}/about`,
    worksFor: { "@id": ORGANIZATION_ID },
    ...(author.jobTitle ? { jobTitle: author.jobTitle } : {}),
    ...(author.knowsAbout.length ? { knowsAbout: author.knowsAbout } : {}),
    ...(author.bio ? { description: author.bio } : {}),
    ...(author.sameAs ? { sameAs: [author.sameAs] } : {}),
    ...(author.image ? { image: `${SITE_URL}${author.image}` } : {}),
  };
}
