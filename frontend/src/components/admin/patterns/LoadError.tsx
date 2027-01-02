import { useTranslation } from "react-i18next";

import ErrorState from "@/components/ui/ErrorState";

interface LoadErrorProps {
  /** One sentence in the admin's pattern: "לא הצלחנו לטעון את …", then at most a short hint. */
  message: string;
  onRetry?: () => void;
  className?: string;
}

/**
 * A page or a section of the admin that didn't load: the sentence and "נסו שוב", frameless, in
 * the admin theme. Every admin load error is one of these, or (inline, inside a list or a dialog)
 * the same sentence pattern with the same `admin:retry` label, so they all read alike.
 */
export default function LoadError({ message, onRetry, className }: LoadErrorProps) {
  const { t } = useTranslation("admin");
  return (
    <ErrorState
      variant="plain"
      message={message}
      onRetry={onRetry}
      retryLabel={t("admin:retry")}
      className={className}
    />
  );
}
