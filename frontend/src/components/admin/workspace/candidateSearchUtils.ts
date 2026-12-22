import type { ApplicationWithDetails } from "@/types/candidates";

export const SEARCH_LIMIT = 8;
const MIN_QUERY_LENGTH = 2;

export function hasSearchableQuery(q: string): boolean {
  return q.trim().length >= MIN_QUERY_LENGTH;
}

/**
 * The endpoint also matches job titles; for a text query keep only
 * applications whose candidate name or email matches, so searching "מנהל"
 * doesn't list everyone who applied to a "מנהל ..." job. A query with digits
 * is a phone lookup and is trusted as the server answered it.
 */
export function matchesCandidate(a: ApplicationWithDetails, q: string): boolean {
  if (/\d/.test(q)) return true;
  const needle = q.trim().toLowerCase();
  return (
    a.candidate.full_name.toLowerCase().includes(needle) ||
    a.candidate.email.toLowerCase().includes(needle)
  );
}
