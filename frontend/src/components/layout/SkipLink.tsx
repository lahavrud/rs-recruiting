import type { MouseEvent } from "react";

import { useTranslation } from "react-i18next";

/** The id the shells give their `<main>`; the skip link's target. */
const MAIN_CONTENT_ID = "main-content";

/**
 * First tab stop of the public and candidate shells: jumps keyboard users
 * past the header and nav. Parked above the viewport until focused.
 *
 * Focus is moved by hand rather than by following `#main-content`: the hash
 * would land in the router's location and in the address bar.
 */
export default function SkipLink() {
  const { t } = useTranslation("nav");

  function handleClick(e: MouseEvent<HTMLAnchorElement>) {
    const main = document.getElementById(MAIN_CONTENT_ID);
    if (!main) return;
    e.preventDefault();
    main.focus();
  }

  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      onClick={handleClick}
      className="fixed start-3 top-3 z-50 -translate-y-24 rounded-sm border border-line-strong bg-chrome px-4 py-2 text-sm text-white focus:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chrome-fg-hover"
    >
      {t("nav:skipToContent")}
    </a>
  );
}
