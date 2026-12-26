import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

import { buttonClass } from "@/components/ui/interaction";
import type { ApplicationWithDetails } from "@/types/candidates";

import { telHref, whatsappNumber } from "../jobPageUtils";

const ICONS = {
  linkedin: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M8 10.5V16M8 7.6v.01M12 16v-5.5M16 16v-3.2a2.3 2.3 0 0 0-4-1.6" />
    </>
  ),
  email: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
    </>
  ),
  whatsapp: (
    <>
      <path d="M3.5 20.5l1.4-4.1A8.6 8.6 0 1 1 8 19.3l-4.5 1.2" />
      <path d="M9 9.2c.2 2.6 2.9 5.2 5.6 5.6l1.2-1.4-1.8-1-1 .8c-1-.4-2-1.4-2.4-2.4l.8-1-1-1.8L9 9.2" />
    </>
  ),
  phone: <path d="M5 4h3.5l1.8 4.6-2.3 1.4a11 11 0 0 0 6 6l1.4-2.3 4.6 1.8V19a2 2 0 0 1-2 2A17 17 0 0 1 3 6a2 2 0 0 1 2-2" />,
} satisfies Record<string, ReactNode>;

/** Which edge of its control a tip is pinned to; centred when unset. */
type TipAlign = "start" | "end";

/** One contact way as an icon link with a tooltip; `name` completes its accessible name. */
export function ContactItem({
  kind,
  href,
  label,
  name,
  tipAlign,
}: {
  kind: keyof typeof ICONS;
  href: string;
  label: string;
  name: string;
  tipAlign?: TipAlign;
}) {
  const external = href.startsWith("http");
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={`${label}: ${name}`}
      className={`${buttonClass({ variant: "quiet", size: "icon" })} group relative`}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5 fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round">
        {ICONS[kind]}
      </svg>
      <Tip label={label} align={tipAlign} />
    </a>
  );
}

/**
 * The tooltip of an icon control, under it on hover and keyboard focus. The
 * control carries the name (`aria-label`) and the classes `group relative`.
 */
export function Tip({ label, align }: { label: string; align?: TipAlign }) {
  return (
    <span
      aria-hidden="true"
      // `start`/`end`: for a control at that content edge, so the tip opens inward. A hidden tip
      // still takes layout room: one past the end edge made the page scroll sideways.
      className={`${align === "start" ? "start-0 " : align === "end" ? "end-0 " : ""}pointer-events-none absolute top-full z-20 mt-1 whitespace-nowrap rounded-sm bg-admin-row px-2 py-1 text-[13px] text-admin-text opacity-0 shadow-admin-pop transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`}
    >
      {label}
    </span>
  );
}

/**
 * Contact as icons with tooltips and labels, not as printed numbers. The link
 * set is plain `tel:`/`mailto:`/`wa.me`; PR 4 replaces the phone and WhatsApp
 * links with its call and opening-message actions (an `onClick` form of `Item`).
 */
export default function ContactIcons({ app }: { app: ApplicationWithDetails }): ReactNode {
  const { t } = useTranslation("admin");
  const c = app.candidate;
  const wa = whatsappNumber(c.phone);
  const tel = telHref(c.phone);
  // Wide: the icons end at the page's end edge, so the last one's tip opens inward.
  const last = tel ? "phone" : wa ? "whatsapp" : "email";
  return (
    <div role="group" aria-label={t("admin:jobPage.contact.label", { name: c.full_name })} className="flex items-center gap-0.5">
      {c.linkedin_url && <ContactItem kind="linkedin" href={c.linkedin_url} label={t("admin:jobPage.contact.linkedin")} name={c.full_name} />}
      <ContactItem kind="email" href={`mailto:${c.email}`} label={t("admin:jobPage.contact.email")} name={c.full_name} tipAlign={last === "email" ? "end" : undefined} />
      {wa && <ContactItem kind="whatsapp" href={`https://wa.me/${wa}`} label={t("admin:jobPage.contact.whatsapp")} name={c.full_name} tipAlign={last === "whatsapp" ? "end" : undefined} />}
      {tel && <ContactItem kind="phone" href={tel} label={t("admin:jobPage.contact.phone")} name={c.full_name} tipAlign="end" />}
    </div>
  );
}
