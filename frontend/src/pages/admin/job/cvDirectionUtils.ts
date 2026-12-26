/**
 * Which way a CV's lines run, so a zoomed CV opens where its lines begin: an English CV at its left
 * edge, a Hebrew one at its right. Many candidates send English CVs, so the app's own RTL is no guide.
 */
export type ReadingDir = "ltr" | "rtl";

/** A pdf.js text item (`getTextContent().items`); marked-content entries have no `str`. */
interface TextItem {
  str?: string;
}

interface TextDoc {
  numPages: number;
  getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
}

/**
 * The share of right-to-left letters (Hebrew, Arabic) among a CV's letters from which it opens on the
 * right. An English or Russian CV has close to none (a Hebrew name at most, a few %). A Hebrew CV in
 * this audience's fields leans on English product names and certifications (Access Control, Lenel
 * OnGuard, ISO 27001, PMP) and still sits near half (41-77% across the fixtures), so a quarter keeps
 * every such CV on the right with room to spare.
 */
const RTL_SHARE_FOR_RTL = 0.25;

/**
 * Emails, URLs and bare domains: long Latin runs that say nothing about the language of the CV. A token's
 * edges stop at Hebrew and Arabic letters, so a label glued to an address (`דוא"ל:noa@x.com`) keeps its own.
 */
const ADDRESS =
  /[^\s\p{Script=Hebrew}\p{Script=Arabic}]*(?:@|:\/\/|www\.|\.[a-z]{2,}\/|\.(?:com|net|org|io|il)\b)[^\s\p{Script=Hebrew}\p{Script=Arabic}]*/giu;
/** Letters only (`\p{L}`): Hebrew vowel points and cantillation marks are Hebrew script, not letters. */
const LETTER = /\p{L}/gu;
const RTL_LETTER = /(?=\p{L})[\p{Script=Hebrew}\p{Script=Arabic}]/gu;

interface LetterCounts {
  rtl: number;
  all: number;
}

/**
 * How many letters the items hold, and how many of them are Hebrew or Arabic. Every other letter (Latin,
 * Cyrillic, Greek, …) reads left to right. Digits, punctuation and addresses don't count.
 */
function letterCounts(items: readonly unknown[]): LetterCounts {
  let rtl = 0;
  let all = 0;
  for (const item of items as TextItem[]) {
    if (typeof item?.str !== "string") continue;
    const words = item.str.replace(ADDRESS, " ");
    rtl += words.match(RTL_LETTER)?.length ?? 0;
    all += words.match(LETTER)?.length ?? 0;
  }
  return { rtl, all };
}

/** RTL from RTL_SHARE_FOR_RTL up; no letters at all (a scanned CV) reads as Hebrew, the site's language. */
function directionOf({ rtl, all }: LetterCounts): ReadingDir {
  if (all === 0) return "rtl";
  return rtl / all >= RTL_SHARE_FOR_RTL ? "rtl" : "ltr";
}

/**
 * The direction a CV's lines run in, from the share of Hebrew and Arabic among all its letters. Not
 * pdf.js's per-item `dir`: pdf.js marks a run `ltr` when under ~30% of it is RTL, so an email or LinkedIn
 * line and Hebrew prose dense with English terms all count as English, and a Hebrew CV in this
 * audience's fields tipped to the left.
 */
export function dominantDirection(items: readonly unknown[]): ReadingDir {
  return directionOf(letterCounts(items));
}

/**
 * Reads a CV's direction from its text: page 1 (where a CV says who the candidate is), or, when page 1
 * has no letters (a scanned cover page), the other pages. Any failure reads as Hebrew, like no text.
 */
export async function readDirection(doc: TextDoc): Promise<ReadingDir> {
  try {
    const first = letterCounts((await (await doc.getPage(1)).getTextContent()).items);
    if (first.all > 0) return directionOf(first);
    const rest = await Promise.all(
      Array.from({ length: doc.numPages - 1 }, async (_, i) => (await (await doc.getPage(i + 2)).getTextContent()).items),
    );
    return dominantDirection(rest.flat());
  } catch {
    return "rtl";
  }
}
