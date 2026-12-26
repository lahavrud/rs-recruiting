/**
 * Which way a CV's lines run, so a zoomed CV opens where its lines begin: an English CV at its left
 * edge, a Hebrew one at its right. Many candidates send English CVs, so the app's own RTL is no guide.
 */
export type ReadingDir = "ltr" | "rtl";

/** A pdf.js text item (`getTextContent().items`); marked-content entries have no `str`. */
interface TextItem {
  str?: string;
  dir?: string;
}

interface TextDoc {
  numPages: number;
  getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
}

/** Whitespace says nothing about direction, and pdf.js marks it ltr. */
const WHITESPACE = /\s/g;

/**
 * The direction most of the text runs in, weighted by length, from pdf.js's own per-item `dir`
 * (`ltr`, `rtl`, or `ttb` for vertical text, which is not counted). A mixed CV goes by the majority;
 * no text at all (a scanned CV) and a tie read as Hebrew, the site's language.
 */
export function dominantDirection(items: readonly unknown[]): ReadingDir {
  let ltr = 0;
  let rtl = 0;
  for (const item of items as TextItem[]) {
    if (typeof item?.str !== "string") continue;
    const weight = item.str.replace(WHITESPACE, "").length;
    if (item.dir === "ltr") ltr += weight;
    else if (item.dir === "rtl") rtl += weight;
  }
  return ltr > rtl ? "ltr" : "rtl";
}

/**
 * Reads a CV's direction from its text: page 1 (where a CV says who the candidate is), or, when page 1
 * has no text (a scanned cover page), the other pages. Any failure reads as Hebrew, like no text.
 */
export async function readDirection(doc: TextDoc): Promise<ReadingDir> {
  try {
    const first = (await (await doc.getPage(1)).getTextContent()).items;
    if (first.some((item) => typeof (item as TextItem)?.str === "string" && (item as TextItem).str!.trim())) {
      return dominantDirection(first);
    }
    const rest = await Promise.all(
      Array.from({ length: doc.numPages - 1 }, async (_, i) => (await (await doc.getPage(i + 2)).getTextContent()).items),
    );
    return dominantDirection(rest.flat());
  } catch {
    return "rtl";
  }
}

