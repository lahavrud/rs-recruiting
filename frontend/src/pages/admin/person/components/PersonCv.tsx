import { useTranslation } from "react-i18next";

import { buttonClass } from "@/components/ui/interaction";
import CvButton from "@/pages/admin/job/components/CvButton";
import type { CandidateAdminRead } from "@/types/candidates";

/**
 * The CV on file: opens in the viewer (which also downloads it). Replacing it is done on an
 * application below, which is where the candidate's file is sent (the job page's own action).
 */
export default function PersonCv({ person }: { person: CandidateAdminRead }) {
  const { t } = useTranslation("admin");
  return (
    <section aria-labelledby="person-cv" className="border-t border-line py-8">
      <h2 id="person-cv" className="text-body font-bold text-fg">
        {t("admin:person.cv.title")}
      </h2>
      {person.resume_path ? (
        <div className="mt-3">
          <CvButton
            resumePath={person.resume_path}
            candidateName={person.full_name}
            label={t("admin:person.cv.open")}
            className={buttonClass({ variant: "secondary", size: "control-sm" })}
          />
        </div>
      ) : (
        <p className="mt-2 text-small text-fg-muted">{t(person.is_deleted ? "admin:person.cv.deleted" : "admin:person.cv.none")}</p>
      )}
    </section>
  );
}
