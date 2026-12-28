import { Helmet } from "react-helmet-async";

import { withBrand } from "@/utils/seoMeta";

import { SITE_URL, SITE_NAME } from "./SeoHeadUtils";

const DEFAULT_OG_IMAGE = `${SITE_URL}/hero-city.jpg`;

interface SeoHeadProps {
  title: string;
  description: string;
  canonical?: string;
  ogImage?: string;
  ogType?: "website" | "article";
  /** Pass a single object or an array to emit multiple JSON-LD blocks. */
  structuredData?: object | object[];
  noIndex?: boolean;
  /** With `noIndex`: still let crawlers follow the links on the page (a hub with no jobs yet). */
  follow?: boolean;
  /** Append " | RS Recruiting" (default). Pass false when the title already decided about the brand. */
  brand?: boolean;
}

export default function SeoHead({
  title,
  description,
  canonical,
  ogImage = DEFAULT_OG_IMAGE,
  ogType = "website",
  structuredData,
  noIndex = false,
  follow = false,
  brand = true,
}: SeoHeadProps) {
  // Keyword first, brand last, once (withBrand skips a title that has it).
  const fullTitle = brand ? withBrand(title) : title;

  return (
    <Helmet>
      <title>{fullTitle}</title>
      <meta name="description" content={description} />
      {noIndex && (
        <meta name="robots" content={follow ? "noindex,follow" : "noindex,nofollow"} />
      )}
      {canonical && <link rel="canonical" href={canonical} />}

      {/* Open Graph */}
      <meta property="og:title" content={fullTitle} />
      <meta property="og:description" content={description} />
      <meta property="og:type" content={ogType} />
      <meta property="og:site_name" content={SITE_NAME} />
      {canonical && <meta property="og:url" content={canonical} />}
      <meta property="og:image" content={ogImage} />
      <meta property="og:locale" content="he_IL" />

      {/* Twitter / X */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      <meta name="twitter:description" content={description} />
      <meta name="twitter:image" content={ogImage} />

      {/* JSON-LD structured data — single object or array of schemas */}
      {Array.isArray(structuredData)
        ? structuredData.map((schema, i) => (
            <script key={i} type="application/ld+json">
              {JSON.stringify(schema)}
            </script>
          ))
        : structuredData && (
            <script type="application/ld+json">
              {JSON.stringify(structuredData)}
            </script>
          )}
    </Helmet>
  );
}
