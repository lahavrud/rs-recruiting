import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import Eyebrow from "@/components/ui/Eyebrow";
import { useFetch } from "@/hooks/useFetch";
import { getJobCategories } from "@/services/jobs";

/**
 * Links to the job hubs that have open jobs. Renders nothing while loading,
 * on error, or when every hub is empty: an empty hub is noindex, so it is not
 * advertised.
 */
export default function JobHubLinks({ className = "" }: { className?: string }) {
  const { t } = useTranslation("publicJobs");
  const { data } = useFetch(getJobCategories, []);
  const hubs = (data ?? []).filter((h) => h.job_count > 0);
  if (hubs.length === 0) return null;

  return (
    <nav aria-label={t("publicJobs:hub.linksTitle")} className={className}>
      <Eyebrow>{t("publicJobs:hub.linksTitle")}</Eyebrow>
      <ul className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
        {hubs.map((hub) => (
          <li key={hub.slug}>
            <Link
              to={`/jobs/category/${hub.slug}`}
              className="text-sm font-medium text-copper underline underline-offset-4 transition-colors hover:text-gold"
            >
              {hub.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
