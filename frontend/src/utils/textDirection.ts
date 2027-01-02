const LATIN = /\p{Script=Latin}/gu;
const RTL = /[\p{Script=Hebrew}\p{Script=Arabic}]/gu;

/**
 * The direction of a block of free text (a job's summary or description), by the script most of
 * its letters are in: "ltr" only when Latin letters outnumber Hebrew and Arabic ones, else "rtl".
 * `dir="auto"` goes by the first strong letter instead, so a Hebrew description that opens with
 * a company's English name ("Acme Facilities Co. מגייסת…") would turn entirely left-to-right.
 * Set it on the paragraph: an English text then reads as a left-aligned block, its lists lined up.
 */
export function proseDir(text: string | null | undefined): "ltr" | "rtl" {
  if (!text) return "rtl";
  const latin = text.match(LATIN)?.length ?? 0;
  const rtl = text.match(RTL)?.length ?? 0;
  return latin > rtl ? "ltr" : "rtl";
}
