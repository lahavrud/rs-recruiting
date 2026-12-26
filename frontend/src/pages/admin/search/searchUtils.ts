/**
 * What the person search sends for what was typed. The one place the query is shaped:
 * the backend (`candidate_matches_search` in `services/admin/_filters.py`) does the
 * matching, phone normalisation included (+972 or a leading 0, dashes and spaces).
 *
 * #1282 adds `utils/phoneSearch.ts` (`isPhoneQueryTooShort`, `phoneDigitTerms`) and
 * strips direction marks on the backend too; when it lands, this function calls it
 * instead of carrying its own copy of the rule.
 */

/** The search endpoint's minimum (`q` min_length). */
export const SEARCH_MIN_CHARS = 2;
/** Mirrors `PHONE_SEARCH_MIN_DIGITS` in `_filters.py`: fewer digits match too many numbers. */
export const PHONE_MIN_DIGITS = 4;

// Direction marks a number copied from WhatsApp carries around it (LRM, RLM, embeddings, isolates).
const BIDI_MARKS = /[‎‏‪-‮⁦-⁩]/g;
// Only what a typed phone number is made of.
const PHONE_SHAPED = /^[\d\s()+.-]+$/;

export type SearchHint = "tooShort" | "phoneTooShort";

export interface SearchQuery {
  /** What to send, or null when nothing should be sent yet. */
  q: string | null;
  /** Why nothing is sent, when something was typed. */
  hint: SearchHint | null;
}

export function searchQuery(raw: string): SearchQuery {
  const text = raw.replace(BIDI_MARKS, "").trim();
  if (text === "") return { q: null, hint: null };
  if (text.length < SEARCH_MIN_CHARS) return { q: null, hint: "tooShort" };
  if (PHONE_SHAPED.test(text) && text.replace(/\D/g, "").length < PHONE_MIN_DIGITS) {
    return { q: null, hint: "phoneTooShort" };
  }
  return { q: text, hint: null };
}
