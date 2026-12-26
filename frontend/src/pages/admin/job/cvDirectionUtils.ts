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
 * The share of Hebrew among a CV's letters from which it opens on the right. An English CV has close
 * to no Hebrew (a Hebrew name at most, a few %). A Hebrew CV in this audience's fields leans on English
 * product names and certifications (Access Control, Lenel OnGuard, ISO 27001, PMP) and still sits near
 * half (52% in the reviewer's example), so a quarter keeps every such CV on the right with room to spare.
 */
const HEBREW_SHARE_FOR_RTL = 0.25;

/** Emails, URLs and bare domains: long Latin runs that say nothing about the language of the CV. */
const ADDRESS = /\S*(?:@|:\/\/|www\.|\.[a-z]{2,}\/|\.(?:com|net|org|io|il)\b)\S*/giu;
const HEBREW_LETTER = /(?=\p{L})\p{Script=Hebrew}/gu;
const LATIN_LETTER = /(?=\p{L})\p{Script=Latin}/gu;

/** How many Hebrew and Latin letters the items hold; digits, punctuation and addresses don't count. */
function letterCounts(items: readonly unknown[]): { hebrew: number; latin: number } {
  let hebrew = 0;
  let latin = 0;
  for (const item of items as TextItem[]) {
    if (typeof item?.str !== "string") continue;
    const words = item.str.replace(ADDRESS, " ");
    hebrew += words.match(HEBREW_LETTER)?.length ?? 0;
    latin += words.match(LATIN_LETTER)?.length ?? 0;
  }
  return { hebrew, latin };
}

/**
 * The direction a CV's lines run in, from the share of Hebrew among its letters: Hebrew from
 * HEBREW_SHARE_FOR_RTL up, English below it. Not pdf.js's per-item `dir`: pdf.js marks a run `ltr`
 * when under ~30% of it is RTL, so an email or LinkedIn line and Hebrew prose dense with English terms
 * all count as English, and a Hebrew CV in this audience's fields tipped to the left. No letters at all
 * (a scanned CV) read as Hebrew, the site's language.
 */
export function dominantDirection(items: readonly unknown[]): ReadingDir {
  const { hebrew, latin } = letterCounts(items);
  if (hebrew + latin === 0) return "rtl";
  return hebrew / (hebrew + latin) >= HEBREW_SHARE_FOR_RTL ? "rtl" : "ltr";
}

/**
 * Reads a CV's direction from its text: page 1 (where a CV says who the candidate is), or, when page 1
 * has no letters (a scanned cover page), the other pages. Any failure reads as Hebrew, like no text.
 */
export async function readDirection(doc: TextDoc): Promise<ReadingDir> {
  try {
    const first = (await (await doc.getPage(1)).getTextContent()).items;
    const { hebrew, latin } = letterCounts(first);
    if (hebrew + latin > 0) return dominantDirection(first);
    const rest = await Promise.all(
      Array.from({ length: doc.numPages - 1 }, async (_, i) => (await (await doc.getPage(i + 2)).getTextContent()).items),
    );
    return dominantDirection(rest.flat());
  } catch {
    return "rtl";
  }
}
