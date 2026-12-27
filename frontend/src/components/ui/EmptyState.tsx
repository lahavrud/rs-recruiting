import type { ReactNode } from "react";

import Eyebrow from "@/components/ui/Eyebrow";

interface EmptyStateProps {
  /** Required for the default card; the plain variant has none. */
  eyebrow?: string;
  headline: string;
  /** Text, or text with inline elements (an address kept on one line, say). */
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  /** "plain": no box, eyebrow or rule, just text on the page, in the theme's text tones. */
  variant?: "card" | "plain";
  /**
   * The headline is the page's <h1> (same look): the empty state stands in for a whole page. It
   * carries `data-page-heading`, so `usePageTitle` focuses it on arrival: render it only where no
   * other `data-page-heading` is on the page.
   */
  isPageTitle?: boolean;
}

/**
 * Empty-state placeholder for list pages: copper eyebrow, gold rule,
 * headline, optional sub, optional CTA. Same visual idiom as `PageHeader`.
 */
export default function EmptyState({
  eyebrow,
  headline,
  description,
  action,
  className = "",
  variant = "card",
  isPageTitle = false,
}: EmptyStateProps) {
  const Heading = isPageTitle ? "h1" : "h2";
  const headingProps = isPageTitle ? { "data-page-heading": true } : {};
  if (variant === "plain") {
    return (
      <div className={`py-14 ${className}`}>
        <Heading {...headingProps} className="text-xl font-semibold text-fg">{headline}</Heading>
        {description && (
          <p className="mt-2 max-w-md text-base text-fg-muted">{description}</p>
        )}
        {action && <div className="mt-5">{action}</div>}
      </div>
    );
  }
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-xl border border-white/8 bg-card px-6 py-16 text-center ${className}`}
    >
      {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
      <div className="mt-3 h-px w-8 bg-copper/40" />
      <Heading {...headingProps} className="mt-5 text-xl font-semibold text-white/85">{headline}</Heading>
      {description && (
        <p className="mt-2 max-w-sm text-sm text-white/50">{description}</p>
      )}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}
