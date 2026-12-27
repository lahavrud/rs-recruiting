import { useTranslation } from "react-i18next";
import { Link, type To } from "react-router-dom";

import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";

interface JobLoadErrorProps {
  /** 404: the job is closed or never existed (the public API hides both). */
  isNotFound: boolean;
  /** Shown for any other failure, with a retry button. */
  errorMessage: string;
  onRetry: () => void;
  backTo?: To;
}

/**
 * Failed load of a single public job (detail page and apply page). Sits in
 * the page frame below the fixed header: a bare early-return box rendered
 * behind the header, so the page looked blank with only a back link.
 */
export default function JobLoadError({
  isNotFound,
  errorMessage,
  onRetry,
  backTo = "/jobs",
}: JobLoadErrorProps) {
  const { t } = useTranslation("publicJobs");
  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-24 pb-16">
      {isNotFound ? (
        <EmptyState
          headline={t("publicJobs:jobGone.title")}
          description={t("publicJobs:jobGone.description")}
          action={
            <Link
              to={backTo}
              className="inline-block rounded-sm bg-action px-4 py-2 text-sm font-medium text-on-action transition hover:bg-action-hover"
            >
              {t("publicJobs:jobGone.cta")}
            </Link>
          }
        />
      ) : (
        <>
          <ErrorState message={errorMessage} onRetry={onRetry} />
          <div className="mt-6 text-center">
            <Link to={backTo} className="text-sm text-white/50 transition hover:text-copper">
              {t("publicJobs:detail.backToJobs")}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
