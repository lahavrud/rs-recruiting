import type { ReactNode } from "react";

export default function SettingsCard({
  icon,
  title,
  children,
  headingLevel = 3,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  /** 2 where the card sits right under the page's h1 (the admin profile); 3 under a section. */
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section className="flex flex-col rounded-xl border border-white/6 bg-card-raised/40 p-5">
      <header className="mb-3 flex items-center gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-white/5 text-white/55">
          {icon}
        </span>
        <Heading className="text-sm font-medium text-white/80">{title}</Heading>
      </header>
      <div className="flex flex-1 flex-col">{children}</div>
    </section>
  );
}
