import { useTranslation } from "react-i18next";

import Eyebrow from "@/components/ui/Eyebrow";
import type { JobRead } from "@/types/jobs";
import { formatSalary } from "@/utils/salary";
import { proseDir } from "@/utils/textDirection";

/**
 * A job waiting for approval (or a closed one, under its own `label`), read-only,
 * with what a candidate will read on the site: the summary, salary, place and tags, the description and the
 * requirements. Approving publishes exactly this, so the admin reads it first.
 */
// Company-written text (a URL in the description, a long token in a requirement) wraps
// instead of widening the desk or the phone's stages column.
export default function JobPreview({ job, label, className = "" }: { job: JobRead; label?: string; className?: string }) {
  const { t } = useTranslation(["admin", "common"]);
  const title = label ?? t("admin:jobPage.preview.label");
  const salary = formatSalary(t, job.salary_min, job.salary_max, { perMonth: true });
  return (
    <article aria-label={title} className={`max-w-[768px] text-fg ${className}`}>
      {/* No title: the job header shows it, right beside or above. */}
      <Eyebrow>{title}</Eyebrow>
      {/* The summary and description take their direction from the script most of their letters are in
          (proseDir, on the paragraph): an English text reads as a left-aligned block with its periods at their
          ends, and a Hebrew one that opens with a Latin name stays right to left, as dir="auto" would not. */}
      {job.short_description && (
        <p dir={proseDir(job.short_description)} className="mt-3 max-w-[62ch] text-body leading-relaxed wrap-anywhere">
          {job.short_description}
        </p>
      )}
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-body">
        <dt className="text-fg-muted">{t("admin:jobPage.preview.salary")}</dt>
        <dd>{salary ?? t("admin:jobPage.preview.noSalary")}</dd>
        <dt className="text-fg-muted">{t("admin:jobPage.preview.location")}</dt>
        <dd className="wrap-anywhere">{job.location}</dd>
      </dl>
      {job.tags.length > 0 && <p className="mt-3 text-small text-fg-muted">{job.tags.join(" · ")}</p>}
      <span aria-hidden="true" className="brass-hairline my-6 block h-px w-[min(420px,70%)]" />
      <section>
        <h3 className="text-body font-semibold">{t("admin:jobPage.preview.aboutRole")}</h3>
        <p dir={proseDir(job.description)} className="mt-2 max-w-[62ch] whitespace-pre-wrap text-body leading-relaxed wrap-anywhere">
          {job.description}
        </p>
      </section>
      {job.requirements.length > 0 && (
        <section className="mt-6">
          <h3 className="text-body font-semibold">{t("admin:jobPage.preview.requirements")}</h3>
          <ul className="mt-2 space-y-1.5 text-body leading-relaxed">
            {job.requirements.map((req, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span aria-hidden="true" className="mt-[0.6em] size-1.5 shrink-0 bg-copper" />
                <span className="min-w-0 wrap-anywhere">
                  {/* Its own direction: an English requirement keeps its period at its end. */}
                  <span dir="auto">{req.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
