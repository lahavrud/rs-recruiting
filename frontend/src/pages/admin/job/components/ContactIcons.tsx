import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

import Icon, { type IconName } from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";
import type { ApplicationWithDetails } from "@/types/candidates";

import { telHref, whatsappNumber } from "../jobPageUtils";

/** The contact ways, by the icon each shows. */
const ICONS = {
  linkedin: "linkedin",
  email: "mail",
  emailSuppressed: "mail-undeliverable",
  whatsapp: "whatsapp",
  phone: "phone",
} as const satisfies Record<string, IconName>;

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
      className={`${buttonClass({ variant: "quiet", size: "icon" })} group pointer-events-auto relative`}
    >
      <Icon name={ICONS[kind]} className={kind === "emailSuppressed" ? "text-destructive" : undefined} />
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
      className={`${align === "start" ? "start-0 " : align === "end" ? "end-0 " : ""}pointer-events-none absolute top-full z-20 mt-1 whitespace-nowrap rounded-sm bg-surface-row px-2 py-1 text-meta text-fg opacity-0 shadow-admin-pop transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100`}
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
  const suppressed = app.candidate_email_suppressed;
  const group = (
    <div role="group" aria-label={t("admin:jobPage.contact.label", { name: c.full_name })} className="flex items-center gap-0.5">
      {c.linkedin_url && <ContactItem kind="linkedin" href={c.linkedin_url} label={t("admin:jobPage.contact.linkedin")} name={c.full_name} />}
      {/* SES bounced it hard or the candidate complained: the app no longer emails it (#1286). */}
      <ContactItem
        kind={suppressed ? "emailSuppressed" : "email"}
        href={`mailto:${c.email}`}
        label={t(suppressed ? "admin:jobPage.contact.emailSuppressed" : "admin:jobPage.contact.email")}
        name={c.full_name}
        tipAlign={last === "email" ? "end" : undefined}
      />
      {wa && <ContactItem kind="whatsapp" href={`https://wa.me/${wa}`} label={t("admin:jobPage.contact.whatsapp")} name={c.full_name} tipAlign={last === "whatsapp" ? "end" : undefined} />}
      {tel && <ContactItem kind="phone" href={tel} label={t("admin:jobPage.contact.phone")} name={c.full_name} tipAlign="end" />}
    </div>
  );
  if (!suppressed) return group;
  // A phone or a touch screen never shows the tip, so the state is written out there. The
  // link already carries it in its name, so screen readers skip this copy.
  return (
    <div>
      {group}
      <p aria-hidden="true" className="mt-1 hidden text-meta text-destructive max-wide:block pointer-coarse:block">
        {t("admin:jobPage.contact.emailSuppressed")}
      </p>
    </div>
  );
}
