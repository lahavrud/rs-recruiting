import type { ReactNode, Ref } from "react";

import Eyebrow from "@/components/ui/Eyebrow";
import { cx } from "@/design/cx";

import { TITLE_TYPE_CLS } from "./pageTitleStyles";

interface PageTitleProps {
  /** The page's name: its one h1. */
  title: ReactNode;
  /** A short tracked label above the title, outside the h1 (the h1 is the title alone). */
  eyebrow?: ReactNode;
  /** One line under the title: what the page holds, a count, a status. */
  subtitle?: ReactNode;
  /** The page's own actions, at the end of the title row; they wrap under it on a narrow screen. */
  actions?: ReactNode;
  /** The way back (a quiet link), above everything. */
  back?: ReactNode;
  /** More of the header under the subtitle: a record's contact line, its account state. */
  children?: ReactNode;
  /**
   * The brass hairline that closes the header where unruled content follows (the list pages, the MFA
   * setup). Not where tabs or ruled sections follow (settings, a record), or on a not-found message.
   */
  hairline?: boolean;
  /**
   * The h1 carries `data-page-heading`, so `usePageTitle` focuses it on arrival. False where the
   * page puts focus somewhere else itself (the MFA setup's code field).
   */
  focusOnArrival?: boolean;
  /** For a page that focuses the heading itself (a load error, which has no title change). */
  headingRef?: Ref<HTMLHeadingElement>;
  tabIndex?: number;
  /** `auto` for a person's or company's name, which may be written in Latin letters. */
  dir?: "auto";
  /**
   * `div` where the title sits outside any `<main>` (the bare MFA setup page): a `<header>` there
   * would become a banner landmark.
   */
  as?: "header" | "div";
  /** Spacing around the header (it has `mb-8`), e.g. a minimum height while its subtitle loads. */
  className?: string;
}

/**
 * The admin page title: back link, eyebrow, the h1 in the title type (`TITLE_TYPE_CLS`), subtitle,
 * actions, and (optionally) a brass hairline. Every admin page's h1 is one of these, so titles share one size,
 * face, colour and place.
 */
export default function PageTitle({
  title,
  eyebrow,
  subtitle,
  actions,
  back,
  children,
  hairline = false,
  focusOnArrival = true,
  headingRef,
  tabIndex,
  dir,
  as: Root = "header",
  className,
}: PageTitleProps) {
  return (
    <Root className={cx("mb-8", className)}>
      {back && <div className="mb-1">{back}</div>}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {eyebrow && (
            <Eyebrow size="md" className="mb-2">
              {eyebrow}
            </Eyebrow>
          )}
          <h1
            ref={headingRef}
            data-page-heading={focusOnArrival ? true : undefined}
            tabIndex={tabIndex}
            dir={dir}
            className={`${TITLE_TYPE_CLS} outline-none`}
          >
            {title}
          </h1>
          {subtitle != null && (
            <p className="mt-3 max-w-[56ch] text-body text-fg-muted">
              {subtitle}
            </p>
          )}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
      {hairline && (
        <span
          aria-hidden="true"
          className="brass-hairline mt-5 block h-px w-[min(420px,70%)]"
        />
      )}
    </Root>
  );
}
