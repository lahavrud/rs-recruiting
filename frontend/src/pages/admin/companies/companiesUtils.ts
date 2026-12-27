import { isOpenJob, newCount } from "@/components/admin/workspace/jobCounts";
import type { PendingCompanyRead } from "@/types/companies";
import type { InviteTokenRead } from "@/types/invites";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";
import { phoneDigitTerms } from "@/utils/phoneSearch";

// +972 or 00972 stands for the leading 0 (`_IL_PREFIX` in services/admin/_filters.py).
const IL_PREFIX = /^(00)?972/;

/** A company row shows this many of its open jobs by name; the rest as "and N more". */
export const MAX_JOBS_SHOWN = 3;

/**
 * Each company's open jobs (the home's definition, `isOpenJob`), keyed by company:
 * the ones with new candidates first (most new first), then by title.
 */
export function openJobsByCompany(jobs: readonly JobApplicationCounts[]): Map<number, JobApplicationCounts[]> {
  const byCompany = new Map<number, JobApplicationCounts[]>();
  for (const job of jobs) {
    if (!isOpenJob(job)) continue;
    const list = byCompany.get(job.company_id) ?? [];
    list.push(job);
    byCompany.set(job.company_id, list);
  }
  for (const list of byCompany.values()) {
    list.sort((a, b) => newCount(b) - newCount(a) || a.title.localeCompare(b.title, "he"));
  }
  return byCompany;
}

/**
 * The page's search over what is already loaded: text as a case-insensitive substring,
 * phones by digits (+972 read as a leading 0), with the admin search's phone rule.
 */
export function matchesQuery(
  query: string,
  text: readonly (string | null | undefined)[],
  phones: readonly (string | null | undefined)[] = [],
): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return true;
  if (text.some((s) => s?.toLocaleLowerCase().includes(q))) return true;
  const terms = phoneDigitTerms(query);
  return phones.some((p) => {
    // Both the stored digits and their local form, as the backend compares (`_filters.py`).
    const digits = (p ?? "").replace(/\D/g, "");
    const local = digits.replace(IL_PREFIX, "0");
    return digits !== "" && terms.some((term) => digits.includes(term) || local.includes(term));
  });
}

/** The pending section's search: the company, its contact person, the account email and mobile. */
export function matchesPendingCompany(row: PendingCompanyRead, query: string): boolean {
  const p = row.company_profile;
  return matchesQuery(query, [p.name, p.contact_first_name, p.contact_last_name, row.user.email], [p.contact_mobile_phone]);
}

/** The invites section's search: the invited address, the company and its contact person. */
export function matchesInvite(invite: InviteTokenRead, query: string): boolean {
  return matchesQuery(query, [invite.email, invite.company_name, invite.contact_first_name, invite.contact_last_name]);
}

const timeOf = (d: Date) => d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/**
 * When an invite's link expires. Links last two hours, so a date alone says little: today it is
 * the time ("02:53"), still ahead on another day the date and time, long past just the date.
 */
/** The invite's link has run out (its status may still read PENDING until a listing sweeps it). */
export function isInviteExpired(iso: string, now: Date = new Date()): boolean {
  return new Date(iso) <= now;
}

export function inviteExpiryLabel(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (sameDay(at, now)) return timeOf(at);
  if (at > now) return `${formatDateLong(iso)}, ${timeOf(at)}`;
  return formatDateLong(iso);
}
