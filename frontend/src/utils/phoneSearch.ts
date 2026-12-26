/**
 * The admin search's phone rule, for hints only: the backend decides what
 * matches. Mirrors `_phone_digit_terms` in
 * `libs/shared/rs_shared/services/admin/_filters.py`; change both together.
 */

/** Fewest digits (after +972 → 0) for the search to match a phone. */
export const PHONE_SEARCH_MIN_DIGITS = 4;

// ASCII digits, Python's ASCII whitespace and what people type between digits.
const PHONE_SHAPED = /^[0-9 \t\n\r\f\v+\-().]+$/;
const IL_PREFIX = /^(00)?972/;
// A full international number has at least this many digits.
const INTL_MIN_DIGITS = 10;

/** Digits only, plus a separator or two: "050-123", "+972 (50) 1". */
export function isPhoneShaped(query: string): boolean {
  return PHONE_SHAPED.test(query.trim());
}

/** The digits the search compares, with an international +972/00972 read as 0. */
function localDigits(query: string): string {
  const q = query.trim();
  const raw = q.replace(/[^0-9]/g, "");
  const isInternational = q.startsWith("+") || raw.startsWith("00") || raw.length >= INTL_MIN_DIGITS;
  return isInternational ? raw.replace(IL_PREFIX, "0") : raw;
}

/**
 * A phone-shaped query too short to match any phone: "050", "+972 5". The
 * search then checks only names and emails, so an empty list says nothing
 * about the number.
 */
export function isPhoneQueryTooShort(query: string): boolean {
  return isPhoneShaped(query) && localDigits(query).length < PHONE_SEARCH_MIN_DIGITS;
}

/** `dir` for echoing a query: LTR for a phone, so "+972 50 123" keeps its order. */
export function queryDir(query: string): "ltr" | "auto" {
  return isPhoneShaped(query) ? "ltr" : "auto";
}
