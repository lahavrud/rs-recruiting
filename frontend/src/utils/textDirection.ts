const LATIN = /\p{Script=Latin}/gu;
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}]/gu;
/** Addresses are Latin whatever language the text is in, so they don't count. */
const URLS_AND_EMAILS = /\b(?:https?:\/\/|www\.)\S+|\S+@\S+/giu;
/**
 * Latin must outnumber Hebrew and Arabic letters this many times over. Hebrew is written without
 * vowel letters, so a Hebrew word has fewer letters than an English one: a plain majority turned a
 * one-line Hebrew summary naming "Acme Facilities Management Ltd." left to right.
 */
const LATIN_MARGIN = 3;

/**
 * The direction of a block of free text (a job's summary or description): "ltr" only when the text
 * is clearly Latin (more than 3× the Hebrew/Arabic letters, URLs and emails ignored), else "rtl",
 * the page's direction. `dir="auto"` goes by the first strong letter instead, so a Hebrew
 * description that opens with a company's English name ("Acme Facilities Co. מגייסת…") would turn
 * entirely left to right. Set it on the paragraph: an English text then reads as a left-aligned
 * block, its lists lined up. The trade: a short English sentence with a long Hebrew name stays
 * right to left, as before.
 */
export function proseDir(text: string | null | undefined): "ltr" | "rtl" {
  if (!text) return "rtl";
  const counted = text.replace(URLS_AND_EMAILS, " ");
  const latin = counted.match(LATIN)?.length ?? 0;
  const rtl = counted.match(RTL)?.length ?? 0;
  return latin > LATIN_MARGIN * rtl ? "ltr" : "rtl";
}
