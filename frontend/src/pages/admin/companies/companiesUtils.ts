import { isOpenJob, newCount } from "@/components/admin/workspace/jobCounts";
import type { PendingCompanyRead } from "@/types/companies";
import { InviteTokenStatus } from "@/types/enums";
import type { InviteTokenRead } from "@/types/invites";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatDateLong } from "@/utils/formatDate";
import { phoneDigitTerms } from "@/utils/phoneSearch";

// +972 or 00972 stands for the leading 0 (`_IL_PREFIX` in services/admin/_filters.py).
const IL_PREFIX = /^(00)?972/;

export type CompanySort = "name" | "joined";
export type CompanyOrder = "asc" | "desc";

/** The list's default: by name, A to Z (the order the admin finds a company by). */
export const DEFAULT_COMPANY_SORT = { sort: "name", order: "asc" } as const satisfies {
  sort: CompanySort;
  order: CompanyOrder;
};

/** Each sort's natural direction: names A to Z, join dates newest first. */
const NATURAL_ORDER: Record<CompanySort, CompanyOrder> = { name: "asc", joined: "desc" };

/** The sort `?sort=name|joined` and `?order=asc|desc` name; anything else is the default. */
export function readCompanySort(params: URLSearchParams): { sort: CompanySort; order: CompanyOrder } {
  const rawSort = params.get("sort");
  const sort: CompanySort = rawSort === "joined" || rawSort === "name" ? rawSort : DEFAULT_COMPANY_SORT.sort;
  const rawOrder = params.get("order");
  const order: CompanyOrder = rawOrder === "asc" || rawOrder === "desc" ? rawOrder : NATURAL_ORDER[sort];
  return { sort, order };
}

/** Writes a sort into `?sort=&order=`, leaving out what the default or the sort's natural direction says. */
export function writeCompanySort(params: URLSearchParams, sort: CompanySort, order: CompanyOrder): void {
  params.delete("sort");
  params.delete("order");
  const isDefault = sort === DEFAULT_COMPANY_SORT.sort && order === DEFAULT_COMPANY_SORT.order;
  if (!isDefault) params.set("sort", sort);
  if (!isDefault && order !== NATURAL_ORDER[sort]) params.set("order", order);
}

/** A company row shows this many of its open jobs by name; the rest as "and N more". */
export const MAX_JOBS_SHOWN = 3;

/**
 * Each company's open jobs (the home's definition, `isOpenJob`), keyed by company:
 * the ones with new candidates first (most new first), then by title.
 */
export function openJobsByCompany(
  jobs: readonly JobApplicationCounts[],
): Map<number, JobApplicationCounts[]> {
  const byCompany = new Map<number, JobApplicationCounts[]>();
  for (const job of jobs) {
    if (!isOpenJob(job)) continue;
    const list = byCompany.get(job.company_id) ?? [];
    list.push(job);
    byCompany.set(job.company_id, list);
  }
  for (const list of byCompany.values()) {
    list.sort(
      (a, b) => newCount(b) - newCount(a) || a.title.localeCompare(b.title, "he"),
    );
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
    return (
      digits !== "" &&
      terms.some((term) => digits.includes(term) || local.includes(term))
    );
  });
}

/** The pending section's search: the company, its contact person, the account email and mobile. */
export function matchesPendingCompany(row: PendingCompanyRead, query: string): boolean {
  const p = row.company_profile;
  return matchesQuery(
    query,
    [p.name, p.contact_first_name, p.contact_last_name, row.user.email],
    [p.contact_mobile_phone],
  );
}

/** The invites section's search: the invited address, the company and its contact person. */
export function matchesInvite(invite: InviteTokenRead, query: string): boolean {
  return matchesQuery(query, [
    invite.email,
    invite.company_name,
    invite.contact_first_name,
    invite.contact_last_name,
  ]);
}

const timeOf = (d: Date) =>
  d.toLocaleTimeString("he-IL", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** The invite's link has run out (its status may still read PENDING until a listing sweeps it). */
export function isInviteExpired(iso: string, now: Date = new Date()): boolean {
  return new Date(iso) <= now;
}

/**
 * The row's dates line. A used or revoked invite's link no longer matters, so it says only when
 * it was sent; a live one says until when it works, and one past its expiry when it ran out.
 */
export function inviteDatesKey(
  invite: InviteTokenRead,
  now: Date = new Date(),
): string {
  if (
    invite.status === InviteTokenStatus.USED ||
    invite.status === InviteTokenStatus.REVOKED
  ) {
    return "admin:companiesList.inviteDatesSent";
  }
  return isInviteExpired(invite.expires_at, now)
    ? "admin:companiesList.inviteDatesExpired"
    : "admin:companiesList.inviteDates";
}

/**
 * The invites minus the expired ones an invite sent later to the same address replaced: after a
 * re-invite the old row is only noise. Kept in order (the list is newest first).
 */
export function withoutReplacedInvites(
  invites: readonly InviteTokenRead[],
  now: Date = new Date(),
): InviteTokenRead[] {
  const newest = new Map<string, number>();
  for (const i of invites) {
    const key = i.email.toLowerCase();
    const at = new Date(i.created_at).getTime();
    if (at > (newest.get(key) ?? -Infinity)) newest.set(key, at);
  }
  return invites.filter((i) => {
    const isExpired =
      i.status === InviteTokenStatus.EXPIRED ||
      (i.status === InviteTokenStatus.PENDING && isInviteExpired(i.expires_at, now));
    return (
      !isExpired ||
      new Date(i.created_at).getTime() >= (newest.get(i.email.toLowerCase()) ?? 0)
    );
  });
}

/**
 * When an invite's link expires. Links last two hours, so a date alone says little: today it is
 * the time ("02:53"), still ahead on another day the date and time, long past just the date.
 */
export function inviteExpiryLabel(iso: string, now: Date = new Date()): string {
  const at = new Date(iso);
  if (sameDay(at, now)) return timeOf(at);
  if (at > now) return `${formatDateLong(iso)}, ${timeOf(at)}`;
  return formatDateLong(iso);
}
