import { useId, type ReactNode } from "react";

interface SettingsCardProps {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  /** The anchor a settings index links to. */
  id?: string;
  /** h3 under a page's h2 sections (the default); h2 when the cards are the page's sections. */
  headingLevel?: 2 | 3;
}

/** One settings panel: an icon, a title and its content. Painted with semantic tokens, so a theme scope restyles it. */
export default function SettingsCard({ icon, title, children, id, headingLevel = 3 }: SettingsCardProps) {
  const headingId = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      id={id}
      // An index can send focus here (then Tab continues inside the card); never a Tab stop itself.
      tabIndex={id ? -1 : undefined}
      aria-labelledby={headingId}
      className="flex scroll-mt-6 flex-col rounded-container border border-line bg-surface-panel p-5 focus:outline-none"
    >
      <header className="mb-3 flex items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-control bg-wash-subtle text-fg-muted">
          {icon}
        </span>
        <Heading id={headingId} className="text-(length:--text-body) font-medium text-fg">
          {title}
        </Heading>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}
