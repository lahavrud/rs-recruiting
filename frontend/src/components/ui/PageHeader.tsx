import type { ReactNode } from "react";

import Eyebrow from "@/components/ui/Eyebrow";

interface PageHeaderProps {
  eyebrow: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  /**
   * Render the eyebrow as the page's <h1> (same look). Off by default: the
   * admin pages carry their own sr-only <h1> next to PageHeader.
   */
  isPageTitle?: boolean;
}

export default function PageHeader({
  eyebrow,
  subtitle,
  action,
  className = "",
  isPageTitle = false,
}: PageHeaderProps) {
  return (
    <div
      className={`mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between ${className}`}
    >
      <div>
        <Eyebrow as={isPageTitle ? "h1" : "p"}>{eyebrow}</Eyebrow>
        <div className="mt-3 h-px w-8 bg-copper/40" />
        {subtitle && (
          <p className="mt-4 text-sm text-white/40">{subtitle}</p>
        )}
      </div>
      {action && <div className="w-full sm:w-auto sm:shrink-0">{action}</div>}
    </div>
  );
}
