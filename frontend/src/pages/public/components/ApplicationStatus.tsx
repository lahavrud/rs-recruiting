import { useTranslation } from "react-i18next";

import JobLoadError from "./JobLoadError";

interface ApplicationStatusProps {
  isLoading: boolean;
  /** The job fetch failed; `isNotFound` tells a closed/missing job from an outage. */
  hasError: boolean;
  isNotFound: boolean;
  onRetry: () => void;
}

/**
 * Handles the two early-return states of the application page:
 * - Loading spinner while the job is being fetched
 * - Error state when the job cannot be loaded (404, network, etc.)
 *
 * Returns null when neither condition is active so the parent can render
 * the main form unaffected.
 */
export default function ApplicationStatus({
  isLoading,
  hasError,
  isNotFound,
  onRetry,
}: ApplicationStatusProps) {
  const { t } = useTranslation('publicJobs');

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <div className="text-white/30">
          {t("publicJobs:application.loading")}
        </div>
      </div>
    );
  }

  if (hasError) {
    return (
      <JobLoadError
        isNotFound={isNotFound}
        errorMessage={t("publicJobs:application.errorLoad")}
        onRetry={onRetry}
      />
    );
  }

  return null;
}
