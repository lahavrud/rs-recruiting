import type { ReactNode } from "react";

import { useTranslation } from "react-i18next";

import Icon, { type IconName } from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";
import Tooltip, { type TooltipAlign } from "@/components/ui/Tooltip";
import type { ApplicationWithDetails } from "@/types/candidates";

import { type ContactAudience, CONTACT_ORDER, type ContactKind, openingMessage, whatsappHref } from "../contactUtils";
import { telHref } from "../jobPageUtils";

/** The contact ways, by the icon each shows. */
const ICONS = {
  linkedin: "linkedin",
  email: "mail",
  emailSuppressed: "mail-undeliverable",
  whatsapp: "whatsapp",
  phone: "phone",
} as const satisfies Record<string, IconName>;

/** A tooltip's edge per layout, for a control that sits at one content edge on a phone and another when wide. */
type ResponsiveTooltipAlign = { narrow?: TooltipAlign; wide?: TooltipAlign };

/**
 * The tooltip pinned per layout (passed as its `className`), by the `wide:` breakpoint (900px),
 * which is where the job page moves its contact icons from the start edge to the end edge. Whole
 * class names, so Tailwind finds them.
 */
const TIP_EDGE = {
  narrow: { start: "max-wide:start-0", end: "max-wide:end-0" },
  wide: { start: "wide:start-0", end: "wide:end-0" },
} as const;

/**
 * One contact way as an icon link with a tooltip; `name` completes its accessible name. `tipAlign`
 * is one edge, or one per layout where the control changes edges with the width.
 */
export function ContactItem({
  kind,
  href,
  label,
  name,
  tipAlign,
  className,
}: {
  kind: keyof typeof ICONS;
  href: string;
  label: string;
  name: string;
  tipAlign?: TooltipAlign | ResponsiveTooltipAlign;
  className?: string;
}) {
  const external = href.startsWith("http");
  const responsive = typeof tipAlign === "object" ? tipAlign : null;
  const edgeCls = responsive
    ? [responsive.narrow && TIP_EDGE.narrow[responsive.narrow], responsive.wide && TIP_EDGE.wide[responsive.wide]].filter(Boolean).join(" ")
    : "";
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={`${label}: ${name}`}
      className={[buttonClass({ variant: "quiet", size: "icon" }), "group pointer-events-auto relative", className].filter(Boolean).join(" ")}
    >
      <Icon name={ICONS[kind]} className={kind === "emailSuppressed" ? "text-destructive" : undefined} />
      <Tooltip label={label} align={typeof tipAlign === "string" ? tipAlign : undefined} className={edgeCls} />
    </a>
  );
}

/**
 * A person's ways to reach them as icon links, always in `CONTACT_ORDER` (WhatsApp, call, mail,
 * LinkedIn), each named for the person; every contact icon group in the admin is this one. The
 * WhatsApp chat opens with a greeting already typed, worded for `audience`: by the first name of
 * `greet` (the person written to, passed on purpose: a company's group is named for the company,
 * but its chat greets the contact person, or no one) and, with `jobTitle`, about that job. `edge` is the content edge
 * the group sits at, or one per layout, so the tip of the icon there opens inward.
 */
export function ContactLinks({
  name,
  groupLabel,
  audience,
  greet,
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
  audience: ContactAudience;
  /** Who the chat greets; null or empty greets no one by name. */
  greet: string | null | undefined;
  jobTitle?: string | null;
  phone?: string | null;
  email?: string | null;
  emailSuppressed?: boolean;
  linkedinUrl?: string | null;
  edge?: TooltipAlign | { narrow: TooltipAlign; wide: TooltipAlign };
  className?: string;
}) {
  const { t } = useTranslation("admin");
  const links: Record<ContactKind, string | null> = {
    whatsapp: whatsappHref(phone, openingMessage(t, { audience, name: greet, jobTitle })),
    phone: telHref(phone),
    email: email ? `mailto:${email}` : null,
    linkedin: linkedinUrl || null,
  };
  const shown = CONTACT_ORDER.filter((kind) => links[kind]);
  // The icon at the group's edge: the first at the start edge, the last at the end edge.
  const at = (side: TooltipAlign | undefined, i: number): TooltipAlign | undefined => {
    if (side === "start" && i === 0) return "start";
    return side === "end" && i === shown.length - 1 ? "end" : undefined;
  };
  const tipAlign = (i: number): TooltipAlign | ResponsiveTooltipAlign | undefined =>
    typeof edge === "object" ? { narrow: at(edge.narrow, i), wide: at(edge.wide, i) } : at(edge, i);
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

const JOB_PAGE_EDGE = { narrow: "start", wide: "end" } as const;

/**
 * The job page's contact for the open candidate: the chat opens about this job. The icons start at
 * the start edge on a phone (under the name) and end at the page's end edge when wide, so the tip
 * at that edge opens inward at every width: the suppressed address's long tip once ran off a 400px
 * screen on keyboard focus.
 */
export default function ContactIcons({ app }: { app: ApplicationWithDetails }): ReactNode {
  const { t } = useTranslation("admin");
  const c = app.candidate;
  const suppressed = app.candidate_email_suppressed;
  const group = (
    <ContactLinks
      name={c.full_name}
      audience="candidate"
      greet={c.full_name}
      jobTitle={app.job.title}
      phone={c.phone}
      email={c.email}
      emailSuppressed={suppressed}
      linkedinUrl={c.linkedin_url}
      edge={JOB_PAGE_EDGE}
    />
  );
  if (!suppressed) return group;
  // On a phone or a touch screen the tip shows only while the icon has focus, so the state is
  // written out there. The link already carries it in its name, so screen readers skip this copy.
  return (
    <div>
      {group}
      <p aria-hidden="true" className="mt-1 hidden text-meta text-destructive max-wide:block pointer-coarse:block">
        {t("admin:jobPage.contact.emailSuppressed")}
      </p>
    </div>
  );
}
