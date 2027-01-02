import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

import Icon, { type IconName } from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";
import type { ApplicationWithDetails } from "@/types/candidates";

import { CONTACT_ORDER, type ContactKind, openingMessage, whatsappHref } from "../contactUtils";
import { telHref } from "../jobPageUtils";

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
 * A person's ways to reach them as icon links, always in `CONTACT_ORDER` (WhatsApp, call, mail,
 * LinkedIn), each named for the person; every contact icon group in the admin is this one. The
 * WhatsApp chat opens with a greeting already typed: by first name (`greet`, when it isn't the
 * person in `name`) and, with `jobTitle`, about that job. `edge` is the content edge the group
 * sits at, so the tip of the icon there opens inward.
 */
export function ContactLinks({
  name,
  groupLabel,
  greet = name,
  jobTitle,
  phone,
  email,
  emailSuppressed = false,
  linkedinUrl,
  edge,
  className = "flex items-center gap-0.5",
}: {
  name: string;
  /** The group's name; "יצירת קשר עם <name>" by default. */
  groupLabel?: string;
  greet?: string | null;
  jobTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  emailSuppressed?: boolean;
  linkedinUrl?: string | null;
  edge?: TipAlign;
  className?: string;
}) {
  const { t } = useTranslation("admin");
  const links: Record<ContactKind, string | null> = {
    whatsapp: whatsappHref(phone, openingMessage(t, { name: greet, jobTitle })),
    phone: telHref(phone),
    email: email ? `mailto:${email}` : null,
    linkedin: linkedinUrl || null,
  };
  const shown = CONTACT_ORDER.filter((kind) => links[kind]);
  const tipAlign = (i: number): TipAlign | undefined => {
    if (edge === "start" && i === 0) return "start";
    return edge === "end" && i === shown.length - 1 ? "end" : undefined;
  };
  return (
    <div role="group" aria-label={groupLabel ?? t("admin:jobPage.contact.label", { name })} className={className}>
      {shown.map((kind, i) => {
        // SES bounced the address hard or the candidate complained: the app no longer emails it (#1286).
        const suppressed = kind === "email" && emailSuppressed;
        return (
          <ContactItem
            key={kind}
            kind={suppressed ? "emailSuppressed" : kind}
            href={links[kind] as string}
            label={t(suppressed ? "admin:jobPage.contact.emailSuppressed" : `admin:jobPage.contact.${kind}`)}
            name={name}
            tipAlign={tipAlign(i)}
          />
        );
      })}
    </div>
  );
}

/**
 * The job page's contact for the open candidate: the chat opens about this job. On a wide screen
 * the icons end at the page's end edge, so the last one's tip opens inward.
 */
export default function ContactIcons({ app }: { app: ApplicationWithDetails }): ReactNode {
  const { t } = useTranslation("admin");
  const c = app.candidate;
  const suppressed = app.candidate_email_suppressed;
  const group = (
    <ContactLinks
      name={c.full_name}
      jobTitle={app.job.title}
      phone={c.phone}
      email={c.email}
      emailSuppressed={suppressed}
      linkedinUrl={c.linkedin_url}
      edge="end"
    />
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
