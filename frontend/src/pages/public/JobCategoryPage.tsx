import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";

import ErrorState from "@/components/ui/ErrorState";
import Eyebrow from "@/components/ui/Eyebrow";
import SeoHead from "@/components/ui/SeoHead";
import { SITE_NAME, SITE_URL } from "@/components/ui/SeoHeadUtils";
import { getArticle } from "@/content/articles";
import { useFetch } from "@/hooks/useFetch";
import NotFoundPage from "@/pages/NotFoundPage";
import { getJobCategory } from "@/services/jobs";
import type { JobCategoryRead } from "@/types/jobs";

import { CardSkeleton } from "./components/JobBoardSkeletons";
import JobCardGrid from "./components/JobCardGrid";

const HTTP_NOT_FOUND = 404;
const NOOP = () => {};

function isNotFound(error: unknown): boolean {
  return (error as { response?: { status?: number } } | null)?.response?.status === HTTP_NOT_FOUND;
}

function structuredData(hub: JobCategoryRead, boardName: string) {
  const url = `${SITE_URL}/jobs/category/${hub.slug}`;
  const graph: object[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: SITE_NAME, item: SITE_URL },
        { "@type": "ListItem", position: 2, name: boardName, item: `${SITE_URL}/jobs` },
        { "@type": "ListItem", position: 3, name: hub.name, item: url },
      ],
    },
  ];
  if (hub.jobs.length > 0) {
    graph.push({
      "@type": "ItemList",
      name: hub.name,
      url,
      numberOfItems: hub.jobs.length,
      itemListElement: hub.jobs.slice(0, 10).map((job, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: job.title.trim(),
        url: `${SITE_URL}/jobs/${job.id}`,
      })),
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

/** A job hub: `/jobs/category/:slug`. The copy and the job-to-hub rule come from the API. */
export default function JobCategoryPage() {
  const { slug = "" } = useParams();
  const { t } = useTranslation(["publicJobs"]);
  const { data: hub, loading, error, reload } = useFetch(() => getJobCategory(slug), [slug]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-6 pt-28" role="status" aria-busy="true">
        <div className="grid gap-3 sm:grid-cols-2">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    );
  }
  if (isNotFound(error)) return <NotFoundPage />;
  if (error || !hub) {
    return (
      <div className="mx-auto max-w-4xl px-6 pt-28">
        <ErrorState message={t("publicJobs:hub.loadError")} onRetry={reload} />
      </div>
    );
  }

  const isEmpty = hub.jobs.length === 0;
  const articles = hub.article_slugs.flatMap((s) => {
    const a = getArticle(s);
    return a ? [a] : [];
  });

  return (
    <div className="mx-auto max-w-4xl px-6 pb-14 pt-28">
      <SeoHead
        title={hub.seo_title}
        description={hub.seo_description}
        canonical={`${SITE_URL}/jobs/category/${hub.slug}`}
        ogImage={`${SITE_URL}/og/jobs.svg`}
        structuredData={structuredData(hub, t("publicJobs:hub.breadcrumbJobs"))}
        noIndex={isEmpty}
        follow
      />
      <Eyebrow>{hub.name}</Eyebrow>
      <h1 className="mt-3 text-3xl font-semibold leading-snug text-white/92 sm:text-4xl">
        {hub.h1}
      </h1>
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-white/60 sm:text-base">
        {hub.intro}
      </p>

      <div className="mt-10">
        {isEmpty ? (
          <div className="rounded-xl border border-dashed border-white/10 py-14 text-center">
            <p className="text-sm text-white/50">{t("publicJobs:hub.empty")}</p>
            <Link to="/jobs" className="mt-4 inline-block text-sm text-copper hover:text-gold">
              {t("publicJobs:hub.allJobs")}
            </Link>
          </div>
        ) : (
          <JobCardGrid
            isLoading={false}
            filtered={hub.jobs}
            hasActiveFilter={false}
            searchParamsString=""
            onClearFilters={NOOP}
            sentinelRef={NOOP}
          />
        )}
      </div>

      {articles.length > 0 && (
        <section aria-labelledby="hub-articles" className="mt-14 border-t border-white/8 pt-8">
          <Eyebrow as="h2" id="hub-articles">
            {t("publicJobs:hub.articlesTitle")}
          </Eyebrow>
          <ul className="mt-4 space-y-2">
            {articles.map((a) => (
              <li key={a.slug}>
                <Link
                  to={`/articles/${a.slug}`}
                  className="text-sm text-white/75 transition hover:text-gold"
                >
                  {a.seoTitle ?? a.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isEmpty && (
        <p className="mt-10 text-sm">
          <Link to="/jobs" className="text-copper hover:text-gold">
            {t("publicJobs:hub.allJobs")}
          </Link>
        </p>
      )}
    </div>
  );
}
