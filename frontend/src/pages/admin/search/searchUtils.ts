import { isPhoneQueryTooShort, normalizeQuery } from "@/utils/phoneSearch";

/**
 * What the person search sends for what was typed. The one place the query is shaped:
 * the backend (`candidate_matches_search` in `services/admin/_filters.py`) does the
 * matching, phone normalisation included (+972 or a leading 0, dashes and spaces).
 * The phone rule is the shared one (`utils/phoneSearch.ts`), so the hint agrees with
 * what the backend can match.
 */

/** The search endpoint's minimum (`q` min_length). */
export const SEARCH_MIN_CHARS = 2;
/** Its maximum (`q` max_length): the field takes no more, so a long paste is cut, not refused. */
export const SEARCH_MAX_CHARS = 100;

export type SearchHint = "tooShort" | "phoneTooShort";

export interface SearchQuery {
  /** What to send, or null when nothing should be sent yet. */
  q: string | null;
  /** Why nothing is sent, when something was typed. */
  hint: SearchHint | null;
}

export function searchQuery(raw: string): SearchQuery {
  const text = normalizeQuery(raw);
  if (text === "") return { q: null, hint: null };
  if (text.length < SEARCH_MIN_CHARS) return { q: null, hint: "tooShort" };
  // "+972 5" has 4 digits but only "05" locally: no phone can match it yet.
  if (isPhoneQueryTooShort(text)) return { q: null, hint: "phoneTooShort" };
  return { q: text, hint: null };
}
