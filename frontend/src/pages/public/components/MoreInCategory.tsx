import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import Eyebrow from "@/components/ui/Eyebrow";
import { useFetch } from "@/hooks/useFetch";
import { getJobCategory } from "@/services/jobs";

const MAX_OTHERS = 3;

/** "More jobs in this category" under a job: the hub link plus a few sibling jobs. */
export default function MoreInCategory({ slug, jobId }: { slug: string; jobId: number }) {
  const { t } = useTranslation("publicJobs");
  const { data } = useFetch(() => getJobCategory(slug), [slug]);
  if (!data) return null;
  const others = data.jobs.filter((j) => j.id !== jobId).slice(0, MAX_OTHERS);

  return (
    <section aria-labelledby="more-in-category" className="mt-10 border-t border-white/8 pt-8">
      <Eyebrow as="h2" id="more-in-category">
        {t("publicJobs:hub.moreInCategory")}: {data.name}
      </Eyebrow>
      {others.length > 0 && (
        <ul className="mt-4 space-y-2">
          {others.map((j) => (
            <li key={j.id}>
              <Link to={`/jobs/${j.id}`} className="text-sm text-white/75 transition hover:text-gold">
                {j.title.trim()}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-sm">
        <Link
          to={`/jobs/category/${data.slug}`}
          className="text-copper underline-offset-4 transition hover:text-gold hover:underline"
        >
          {data.h1}
        </Link>
      </p>
    </section>
  );
}
