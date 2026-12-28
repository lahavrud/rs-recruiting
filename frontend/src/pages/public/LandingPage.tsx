import { useEffect, useState } from "react";

import Lenis from "lenis";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import "lenis/dist/lenis.css";
import SeoHead from "@/components/ui/SeoHead";
import { SITE_URL } from "@/components/ui/SeoHeadUtils";
import { siteSchema } from "@/components/ui/seoSchemas";
import { useAuth } from "@/hooks/useAuth";
import { useFetch } from "@/hooks/useFetch";
import { getPublicJobs } from "@/services/jobs";

import JobHubLinks from "./components/JobHubLinks";
import LandingClosingCta from "./components/LandingClosingCta";
import LandingFeaturedJobs from "./components/LandingFeaturedJobs";
import LandingHero from "./components/LandingHero";
import LandingSectors from "./components/LandingSectors";

export default function LandingPage() {
  const { t } = useTranslation(["landing", "seo"]);
  useAuth(); // keeps auth context initialised for child components
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState("");

  // Inertia scrolling, scoped to the landing route only — the rest of the
  // app keeps native scroll. Skipped entirely under prefers-reduced-motion.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const lenis = new Lenis({ autoRaf: true });
    return () => lenis.destroy();
  }, []);

  const { data: jobsPage, loading: isJobsLoading } = useFetch(getPublicJobs, []);
  const jobs = jobsPage?.items ?? [];

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    navigate(
      `/jobs${searchQuery.trim() ? `?q=${encodeURIComponent(searchQuery.trim())}` : ""}`,
    );
  }

  // overflow-x-clip: the hero's skewed plane and pre-reveal translated
  // elements must not widen the document.
  return (
    <div className="font-display relative overflow-x-clip bg-void">
      {/* Container guides: vertical hairlines at the content column's
          edges, running the full page over every section. Hidden below sm
          where the column spans the viewport. z-10 keeps them above section
          backgrounds. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-10 mx-auto hidden max-w-7xl border-x border-white/6 sm:block"
      />
      <SeoHead
        title={t("seo:home.title")}
        description={t("seo:home.description")}
        canonical={SITE_URL}
        ogImage={`${SITE_URL}/og/home.svg`}
        structuredData={siteSchema()}
      />

      <LandingHero
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSearchSubmit={handleSearch}
      />

      <LandingSectors />

      <LandingFeaturedJobs jobs={jobs} isLoading={isJobsLoading} />
      <JobHubLinks className="mx-auto max-w-7xl px-6 py-10 sm:px-12" />

      <LandingClosingCta />
    </div>
  );
}
