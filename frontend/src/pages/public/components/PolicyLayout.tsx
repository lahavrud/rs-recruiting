import type { ReactNode } from "react";

import PageHeader from "@/components/ui/PageHeader";
import SeoHead from "@/components/ui/SeoHead";
import { SITE_URL } from "@/components/ui/SeoHeadUtils";

interface PolicyLayoutProps {
  title: string;
  /** The line above the title: when the document was last updated. */
  eyebrow: string;
  canonicalPath: string;
  /** Meta description; the title when not given. */
  description?: string;
  children: ReactNode;
}

/** The frame of the site's legal documents: privacy, terms, accessibility. */
export default function PolicyLayout({
  title,
  eyebrow,
  canonicalPath,
  description,
  children,
}: PolicyLayoutProps) {
  return (
    <>
      <SeoHead
        title={title}
        description={description ?? title}
        canonical={`${SITE_URL}${canonicalPath}`}
      />
      <div className="flex-1 bg-void">
        {/* Narrow reading column — ~65ch measure keeps legal text legible */}
        <div className="mx-auto max-w-2xl px-6 py-16 sm:py-24">
          <PageHeader eyebrow={eyebrow} />
          <h1 className="text-4xl font-light tracking-tight text-white/90 sm:text-5xl">
            {title}
          </h1>
          <div className="mt-10 space-y-5 border-t border-white/8 pt-10">{children}</div>
        </div>
      </div>
    </>
  );
}
