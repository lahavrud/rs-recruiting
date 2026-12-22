import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Eyebrow from "@/components/ui/Eyebrow";

interface ErrorStateProps {
  message?: string;
  onRetry?: () => void;
  className?: string;
  /** "admin": one line and a retry button, no frame (admin home). */
  variant?: "card" | "admin";
  retryLabel?: string;
}

/**
 * Error placeholder with optional retry button. Falls back to a generic
 * Hebrew message when the caller doesn't pass a specific one.
 */
export default function ErrorState({
  message,
  onRetry,
  className = "",
  variant = "card",
  retryLabel,
}: ErrorStateProps) {
  const { t } = useTranslation('common');
  if (variant === "admin") {
    return (
      <div role="alert" className={`py-14 ${className}`}>
        <p className="text-base text-admin-text">{message ?? t("common:genericError")}</p>
        {onRetry && (
          <Button variant="admin-outline" size="admin-sm" className="mt-4" onClick={onRetry}>
            {retryLabel ?? t("common:retry")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div
      role="alert"
      className={`flex flex-col items-center justify-center rounded-xl border border-danger/30 bg-card px-6 py-16 text-center ${className}`}
    >
      <Eyebrow color="danger">{t("common:errorEyebrow")}</Eyebrow>
      <div className="mt-3 h-px w-8 bg-danger/40" />
      <p className="mt-5 max-w-md text-sm text-white/70">
        {message ?? t("common:genericError")}
      </p>
      {onRetry && (
        <Button variant="ghost" size="md" className="mt-6" onClick={onRetry}>
          {t("common:retry")}
        </Button>
      )}
    </div>
  );
}
