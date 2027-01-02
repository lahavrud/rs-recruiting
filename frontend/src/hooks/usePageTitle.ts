import { useEffect, useRef } from "react";

/**
 * Sets `document.title`, and focuses the main page heading when the page is reached.
 *
 * Focus moves only to a heading this page has not focused yet. A later title change (a job
 * renamed in its edit dialog) keeps the same heading element and so leaves focus where it is;
 * a new page, or a new record (a pane keys its content by record id, so it remounts), mounts a
 * new heading and takes the focus. A pane that swaps records without remounting the heading
 * would keep the old element, and focus would stay where it was.
 *
 * Pages should render an `<h1>` (or any element) with `data-page-heading`
 * so screen readers and keyboard users land on the new page's heading
 * after navigation. The element is briefly given `tabIndex={-1}` so it can
 * receive focus without becoming a keyboard tab stop.
 *
 * `null` leaves the title to another component. No page does this since the candidates
 * split pane (whose `RecordPane` named the page) was replaced by the person page.
 */
export function usePageTitle(title: string | null): void {
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (title === null) return;
    const previous = document.title;
    document.title = title ? `${title} — RS Recruiting` : "RS Recruiting";

    const heading = document.querySelector<HTMLElement>("[data-page-heading]");
    if (heading && heading !== focused.current) {
      focused.current = heading;
      const previousTabIndex = heading.tabIndex;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      // Restore tabIndex on next tick so the element doesn't stay focusable
      // for keyboard tab order.
      const id = window.setTimeout(() => {
        heading.tabIndex = previousTabIndex;
      }, 0);
      return () => {
        window.clearTimeout(id);
        document.title = previous;
      };
    }

    return () => {
      document.title = previous;
    };
  }, [title]);
}
