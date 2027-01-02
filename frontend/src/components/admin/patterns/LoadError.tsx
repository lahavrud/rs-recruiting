import { useEffect, useRef } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import { cx } from "@/design/cx";

import { keepFocusAfterRetry, loadRegionOf } from "./loadErrorFocus";

interface LoadErrorProps {
  /** One sentence in the admin's pattern: "לא הצלחנו לטעון את …", then at most a short hint. */
  message: string;
  onRetry?: () => void;
  /**
   * "block": a page or a section that didn't load, the retry under the sentence. "inline": inside
   * a list, a column, a record or a dialog, the retry as a link beside the sentence.
   */
  variant?: "block" | "inline";
  className?: string;
}

/**
 * Something in the admin that didn't load: the sentence and "נסו שוב" (`admin:retry`), so every
 * load error reads alike. When a retry works the error goes away, and focus moves to the reloaded
 * region's heading (`keepFocusAfterRetry`) instead of falling to <body>.
 */
export default function LoadError({ message, onRetry, variant = "block", className }: LoadErrorProps) {
  const { t } = useTranslation("admin");
  const root = useRef<HTMLDivElement>(null);
  const retried = useRef<HTMLElement | null | undefined>(undefined);

  // Unmounting after a retry means it worked (a failed one leaves the error, and focus on its button).
  useEffect(
    () => () => {
      if (retried.current !== undefined) keepFocusAfterRetry(retried.current);
    },
    [],
  );

  function retry() {
    retried.current = loadRegionOf(root.current);
    onRetry?.();
  }

  if (variant === "inline") {
    return (
      <div ref={root} role="alert" className={cx("flex flex-wrap items-center gap-x-3 text-body text-fg", className)}>
        <span>{message}</span>
        {onRetry && (
          <Button type="button" variant="link" size="control-sm" onClick={retry}>
            {t("admin:retry")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div ref={root} role="alert" className={cx("py-14", className)}>
      <p className="max-w-[62ch] text-body text-fg">{message}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="control-sm" className="mt-4" onClick={retry}>
          {t("admin:retry")}
        </Button>
      )}
    </div>
  );
}
