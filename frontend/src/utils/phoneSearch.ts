/**
 * The admin search's phone rule, for hints only: the backend decides what
 * matches. Mirrors `_phone_digit_terms` in
 * `libs/shared/rs_shared/services/admin/_filters.py`; both are tested against
 * `tests/fixtures/phone_search_cases.json`, so change all three together.
 */

/** Fewest digits (after +972 → 0) for the search to match a phone. */
export const PHONE_SEARCH_MIN_DIGITS = 4;

// ASCII digits, Python's ASCII whitespace and what people type between digits.
const PHONE_SHAPED = /^[0-9 \t\n\r\f\v+\-().]+$/;
const IL_PREFIX = /^(00)?972/;
// A full international number has at least this many digits.
const INTL_MIN_DIGITS = 10;
// Invisible direction marks that WhatsApp Web and contacts apps wrap around a
// copied number: LRM/RLM, the embeddings and overrides, and the isolates, plus
// the BOM (U+FEFF), stripped on both sides since only JS's trim() removes it.
const BIDI_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/** The query as the rule reads it: no direction marks, trimmed. */
export function normalizeQuery(query: string): string {
  return query.replace(BIDI_MARKS, "").trim();
}

/** Digits only, plus a separator or two: "050-123", "+972 (50) 1". */
export function isPhoneShaped(query: string): boolean {
  return PHONE_SHAPED.test(normalizeQuery(query));
}

/**
 * The digit strings the search looks for in phones: the raw digits, plus the
 * local form with a leading 0 for an international number. Empty when the
 * query isn't phone-shaped or has fewer than 4 local digits.
 */
export function phoneDigitTerms(query: string): string[] {
  const q = normalizeQuery(query);
  if (!PHONE_SHAPED.test(q)) return [];
  const raw = q.replace(/[^0-9]/g, "");
  const isInternational = q.startsWith("+") || raw.startsWith("00") || raw.length >= INTL_MIN_DIGITS;
  const local = isInternational ? raw.replace(IL_PREFIX, "0") : raw;
  if (local.length < PHONE_SEARCH_MIN_DIGITS) return [];
  return [...new Set([raw, local])];
}

/**
 * A phone-shaped query too short to match any phone: "050", "+972 5". The
 * search then checks only names and emails, so an empty list says nothing
 * about the number.
 */
export function isPhoneQueryTooShort(query: string): boolean {
  return isPhoneShaped(query) && phoneDigitTerms(query).length === 0;
}

/** `dir` for echoing a query: LTR for a phone, so "+972 50 123" keeps its order. */
export function queryDir(query: string): "ltr" | "auto" {
  return isPhoneShaped(query) ? "ltr" : "auto";
}
