import { firstName, whatsappNumber } from "./jobPageUtils";

import type { TFunction } from "i18next";


/**
 * The one order of the contact icons, wherever a person can be reached: the admin writes on
 * WhatsApp first, then calls, then mails; LinkedIn is for reading, so it comes last.
 */
export const CONTACT_ORDER = ["whatsapp", "phone", "email", "linkedin"] as const;
export type ContactKind = (typeof CONTACT_ORDER)[number];

/** Who the chat is with: a candidate, or a company's contact person (greeted more formally). */
export type ContactAudience = "candidate" | "company";

/**
 * The WhatsApp chat's opening message (the wording is in the locales, `jobPage.contact.opening`,
 * one set per audience): greets the person by first name and, where a job is in context, says
 * why RS is writing (a candidate's application to it, or a company's job). Without a name or a
 * job it falls back to the shorter form rather than leave a gap in the sentence.
 */
export function openingMessage(
  t: TFunction<"admin">,
  {
    audience,
    name,
    jobTitle,
  }: { audience: ContactAudience; name?: string | null; jobTitle?: string | null },
): string {
  const first = name ? firstName(name) : "";
  const job = jobTitle?.trim() ?? "";
  const key = job ? (first ? "job" : "jobNoName") : first ? "general" : "generalNoName";
  return t(`admin:jobPage.contact.opening.${audience}.${key}`, { name: first, job });
}

/** A wa.me link to the number, with the message already typed in; null when there is no number. */
export function whatsappHref(
  phone: string | null | undefined,
  text?: string,
): string | null {
  const number = whatsappNumber(phone);
  if (!number) return null;
  return text
    ? `https://wa.me/${number}?text=${encodeURIComponent(text)}`
    : `https://wa.me/${number}`;
}
