import { useId, type ReactNode } from "react";

interface SettingsGroupProps {
  title: string;
  children: ReactNode;
  /** An anchor a link can name (`#sessions`); focusable by script, never a Tab stop. */
  id?: string;
  /** Under the rows, aligned to the end: the group's one Save. */
  footer?: ReactNode;
}

/**
 * A group of settings: a small title, then rows between thin dividers. Not a card: the page is the
 * surface. Rows are `SettingsRow`/`ExpandRow`, or any list item that brings its own padding.
 */
export default function SettingsGroup({ title, children, id, footer }: SettingsGroupProps) {
  const headingId = useId();
  return (
    <section id={id} tabIndex={id ? -1 : undefined} aria-labelledby={headingId} className="scroll-mt-6 focus:outline-none">
      <h2 id={headingId} className="text-(length:--text-body) font-medium text-fg">
        {title}
      </h2>
      <div className="mt-3 divide-y divide-line border-y border-line">{children}</div>
      {footer && <div className="mt-4 flex justify-end">{footer}</div>}
    </section>
  );
}
