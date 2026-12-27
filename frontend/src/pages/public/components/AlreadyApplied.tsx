import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/interaction";
import SeoHead from "@/components/ui/SeoHead";

interface AlreadyAppliedProps {
  jobId: number;
  applicationId: number;
  /** The application can still be edited (same flag as the job page's button). */
  isEditable: boolean;
}

/**
 * Shown instead of the apply wizard when the logged-in candidate already has
 * a live application for this job (`job.my_application`, the same field the
 * job page uses for "עריכת ההגשה שלי"). A blank form here invited a second
 * application that the server only refuses after all three steps.
 */
export default function AlreadyApplied({ jobId, applicationId, isEditable }: AlreadyAppliedProps) {
  const { t } = useTranslation("publicJobs");
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-24 pb-16">
      <SeoHead title={t("publicJobs:alreadyApplied.title")} description={t("publicJobs:alreadyApplied.title")} noIndex />
      <EmptyState
        isPageTitle
        headline={t("publicJobs:alreadyApplied.title")}
        description={
          isEditable
            ? t("publicJobs:alreadyApplied.editableDescription")
            : t("publicJobs:alreadyApplied.lockedDescription")
        }
        action={
          <div className="flex flex-col items-center gap-4">
            <Link
              to={`/candidate/applications/${applicationId}`}
              className={buttonClass({ variant: "primary", size: "md" })}
            >
              {isEditable
                ? t("publicJobs:detail.editYourApplication")
                : t("publicJobs:alreadyApplied.viewApplication")}
            </Link>
            <Link to={`/jobs/${jobId}`} className="text-sm text-white/50 transition hover:text-copper">
              {t("publicJobs:application.backToJob")}
            </Link>
          </div>
        }
      />
    </div>
  );
}
