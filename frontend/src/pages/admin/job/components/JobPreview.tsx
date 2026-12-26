import { useTranslation } from "react-i18next";

import Eyebrow from "@/components/ui/Eyebrow";
import type { JobRead } from "@/types/jobs";
import { formatSalary } from "@/utils/salary";

/**
 * A job waiting for approval, read-only, with what a candidate will read on
 * the site: the summary, salary, place and tags, the description and the
 * requirements. Approving publishes exactly this, so the admin reads it first.
 */
// Company-written text (a URL in the description, a long token in a requirement) wraps
// instead of widening the desk or the phone's stages column.
export default function JobPreview({ job, className = "" }: { job: JobRead; className?: string }) {
  const { t } = useTranslation(["admin", "common"]);
  const salary = formatSalary(t, job.salary_min, job.salary_max, { perMonth: true });
  return (
    <article aria-label={t("admin:jobPage.preview.label")} className={`max-w-[768px] text-admin-text ${className}`}>
      {/* No title: the job header shows it, right beside or above. */}
      <Eyebrow>{t("admin:jobPage.preview.label")}</Eyebrow>
      {job.short_description && <p className="mt-3 text-[15px] leading-relaxed text-admin-muted wrap-anywhere">{job.short_description}</p>}
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-[15px]">
        <dt className="text-admin-muted">{t("admin:jobPage.preview.salary")}</dt>
        <dd>{salary ?? t("admin:jobPage.preview.noSalary")}</dd>
        <dt className="text-admin-muted">{t("admin:jobPage.preview.location")}</dt>
        <dd className="wrap-anywhere">{job.location}</dd>
      </dl>
      {job.tags.length > 0 && <p className="mt-3 text-[14px] text-admin-muted">{job.tags.join(" · ")}</p>}
      <span aria-hidden="true" className="brass-hairline my-6 block h-px w-[min(420px,70%)]" />
      <section>
        <h3 className="text-[15px] font-semibold">{t("admin:jobPage.preview.aboutRole")}</h3>
        <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed wrap-anywhere">{job.description}</p>
      </section>
      {job.requirements.length > 0 && (
        <section className="mt-6">
          <h3 className="text-[15px] font-semibold">{t("admin:jobPage.preview.requirements")}</h3>
          <ul className="mt-2 space-y-1.5 text-[15px] leading-relaxed">
            {job.requirements.map((req, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span aria-hidden="true" className="mt-[0.6em] size-1.5 shrink-0 bg-copper" />
                <span className="wrap-anywhere">{req.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
