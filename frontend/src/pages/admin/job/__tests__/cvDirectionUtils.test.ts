import { describe, expect, it } from "vitest";

import { dominantDirection, readDirection } from "../cvDirectionUtils";

const en = (str: string) => ({ str, dir: "ltr" });
const he = (str: string) => ({ str, dir: "rtl" });

describe("dominantDirection", () => {
  it("reads an English CV as ltr", () => {
    expect(dominantDirection([en("Richard Williams"), en("Financial Advisor"), en("2014-2017")])).toBe("ltr");
  });

  it("reads a Hebrew CV as rtl, though its phone, email and dates are ltr", () => {
    expect(
      dominantDirection([he("ישראל ישראלי"), en("054-1234567"), he("מנהל מוצר בחברת תוכנה גדולה"), en("2019"), he("ניסיון")]),
    ).toBe("rtl");
  });

  it("goes by the majority of the text in a mixed CV, weighted by length", () => {
    // Three Hebrew items, but most of the text is English.
    const mixed = [he("קורות חיים"), he("שם"), he("טל"), en("Senior backend engineer, distributed systems and data pipelines")];
    expect(dominantDirection(mixed)).toBe("ltr");
    expect(dominantDirection([en("CV"), he("מהנדסת תוכנה בכירה בצוות התשתיות")])).toBe("rtl");
  });

  it("reads no text (a scanned CV) as rtl, the site's language", () => {
    expect(dominantDirection([])).toBe("rtl");
  });

  it("counts neither whitespace, vertical text nor marked-content entries", () => {
    expect(dominantDirection([en("          "), { str: "AAAAAAAAAA", dir: "ttb" }, { type: "beginMarkedContent" }, he("אב")])).toBe("rtl");
  });

  it("reads a tie as rtl", () => {
    expect(dominantDirection([en("ab"), he("אב")])).toBe("rtl");
  });
});

describe("readDirection", () => {
  const docOf = (pages: unknown[][]) => ({
    numPages: pages.length,
    getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1] }) }),
  });

  it("reads page 1", async () => {
    expect(await readDirection(docOf([[en("Richard Williams")], [he("עמוד שני ארוך בעברית בלבד")]]))).toBe("ltr");
  });

  it("reads the other pages when page 1 has no text (a scanned cover page)", async () => {
    expect(await readDirection(docOf([[], [en("Experience")], [en("Education")]]))).toBe("ltr");
    expect(await readDirection(docOf([[en("   ")], [he("ניסיון")]]))).toBe("rtl");
  });

  it("reads rtl when there is no text at all, or the text cannot be read", async () => {
    expect(await readDirection(docOf([[]]))).toBe("rtl");
    const broken = { numPages: 1, getPage: async () => ({ getTextContent: () => Promise.reject(new Error("bad stream")) }) };
    expect(await readDirection(broken)).toBe("rtl");
  });
});
