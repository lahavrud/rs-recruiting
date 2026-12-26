import { describe, expect, it } from "vitest";

import { dominantDirection, readDirection } from "../cvDirectionUtils";

/** pdf.js text items as `getTextContent()` gives them; `dir` is pdf.js's own guess, which the rule ignores. */
const items = (...lines: string[]) => lines.map((str) => ({ str, dir: "ltr" }));

/**
 * The reviewer's Hebrew CV (visual review of #1272, "Delta"), written like this audience's: a long
 * email and LinkedIn header, then Hebrew prose full of English product names. pdf.js marked it
 * ltr 439 to rtl 362, so it opened on the left; it has 357 Hebrew letters to 243 Latin outside addresses.
 */
const MIXED_HEBREW_CV = items(
  "אלכסנדר קונסטנטינובסקי-בן דוד",
  "alexander.konstantinovsky.bendavid@company-mail-services.co.il · 050-1234567 · https://www.linkedin.com/in/alexander-konstantinovsky-ben-david",
  "תקציר",
  "מנהל מבצעי ביטחון ותפעול עם 12 שנות ניסיון בקמפוסים של חברות high-tech, ניהול צוותים של 40+ מאבטחים, הטמעת מערכות Access Control (Lenel OnGuard, Genetec Security Center), CCTV ו-VMS, עבודה מול קב\"ט משרד הביטחון וכתיבת נהלי ISO 27001/ISO 45001.",
  "ניסיון תעסוקתי",
  "Check Point Software Technologies, מנהל ביטחון ותפעול, 2019–היום: ניהול משמרות 24/7 בקמפוס של 3,500 עובדים, בניית סידור העבודה ב-Excel/Power BI, הטמעת Milestone XProtect, הורדת זמן התגובה לאירוע מ-7 דקות ל-90 שניות.",
  "Intel Israel, אחראי מערכות מבנה, 2014–2019: BMS (Honeywell, Siemens Desigo CC), HVAC, PLC, Modbus, BACnet, KNX, DALI, תחזוקה מונעת ושוטפת, ניהול קבלני משנה ותקציב שנתי.",
  "השכלה והסמכות",
  "B.Sc. בהנדסת חשמל, הטכניון. PMP, CISSP, ITIL v4 Foundation, קורס קב\"ט מוסדות חינוך.",
);

const ENGLISH_CV = items(
  "Richard Williams",
  "3665 Margaret Street, Houston, TX 47587 · RichardWilliams@gmail.com · (770) 625-9669",
  "Financial Advisor with 7+ years of experience delivering financial/investment advisory services to high value clients.",
  "Senior Financial Advisor, WELLS FARGO ADVISORS, Houston, TX, August 2020–Present",
  "Deliver financial advice to clients, proposing strategies to achieve short- and long-term objectives.",
);

describe("dominantDirection", () => {
  it("reads an English CV as ltr", () => {
    expect(dominantDirection(ENGLISH_CV)).toBe("ltr");
  });

  it("reads an English CV with only its candidate's Hebrew name as ltr", () => {
    expect(dominantDirection([...items("ישראל ישראלי"), ...ENGLISH_CV])).toBe("ltr");
  });

  it("reads a plain Hebrew CV as rtl, though its phone, email and dates are Latin or digits", () => {
    expect(
      dominantDirection(items("נועה כהן", "noa.cohen@example.com · 050-1234567", "מנהלת מוצר בחברת תוכנה גדולה", "2019 – היום")),
    ).toBe("rtl");
  });

  it("reads a Hebrew CV dense with English product names and a long email and URL header as rtl", () => {
    expect(dominantDirection(MIXED_HEBREW_CV)).toBe("rtl");
  });

  it("ignores emails, URLs and bare domains: a Hebrew CV whose only Latin is its addresses stays rtl", () => {
    const header = "very.long.firstname.lastname.for.testing@a-really-long-company-domain.co.il https://www.linkedin.com/in/firstname-lastname-0123456789 github.com/firstname-lastname";
    expect(dominantDirection(items(header, "מפתח"))).toBe("rtl");
  });

  it("opens on the right from a quarter Hebrew letters up", () => {
    expect(dominantDirection(items("אבג", "abcdefghi"))).toBe("rtl"); // 3 of 12: 25%
    expect(dominantDirection(items("אבג", "abcdefghij"))).toBe("ltr"); // 3 of 13: 23%
  });

  it("counts letters only: digits and punctuation say nothing", () => {
    expect(dominantDirection(items("2019–2024 · 050-1234567 · (+972) · 100% · ★ ✓ —", "ab"))).toBe("ltr");
    expect(dominantDirection(items("2019–2024 · 050-1234567 · (+972) · 100% · ★ ✓ —", "אב"))).toBe("rtl");
  });

  it("does not count Hebrew vowel points as letters", () => {
    // 1 letter (ש) and 2 points against 4 Latin letters: 20%, ltr. Counting the points would make it 43%.
    expect(dominantDirection(items("שָׁ", "abcd"))).toBe("ltr");
  });

  it("keeps the Hebrew label glued to an address", () => {
    // דוא"ל: 4 Hebrew letters against "Senior PM": 33%, rtl. Stripping the label with the address: 0%.
    expect(dominantDirection(items('דוא"ל:noa@x.com', "Senior PM"))).toBe("rtl");
  });

  it("reads a Russian CV as ltr: Cyrillic letters read left to right, even with no Latin outside its email", () => {
    expect(
      dominantDirection(items("Алексей Смирнов", "alexey.smirnov@mail.ru · +972-50-1234567", "Инженер-электрик, 10 лет опыта", "Образование: Технион")),
    ).toBe("ltr");
  });

  it("reads an Arabic CV as rtl, as it does a Hebrew one", () => {
    expect(
      dominantDirection(items("أحمد خليل", "ahmad.khalil@example.com · 052-7654321", "مهندس برمجيات مع خبرة عشر سنوات", "Java, Kotlin, AWS")),
    ).toBe("rtl");
  });

  it("reads no letters at all (a scanned CV) as rtl, the site's language", () => {
    expect(dominantDirection([])).toBe("rtl");
    expect(dominantDirection(items("   ", "2024", "—"))).toBe("rtl");
  });

  it("skips marked-content entries, which have no text", () => {
    expect(dominantDirection([{ type: "beginMarkedContent" }, ...items("Experience")])).toBe("ltr");
  });
});

describe("readDirection", () => {
  const docOf = (pages: unknown[][]) => ({
    numPages: pages.length,
    getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1] }) }),
  });

  it("reads page 1", async () => {
    expect(await readDirection(docOf([items("Richard Williams"), items("עמוד שני ארוך בעברית בלבד")]))).toBe("ltr");
  });

  it("reads the other pages when page 1 has no letters (a scanned cover page)", async () => {
    expect(await readDirection(docOf([[], items("Experience"), items("Education")]))).toBe("ltr");
    expect(await readDirection(docOf([items("   ", "2024"), items("ניסיון")]))).toBe("rtl");
  });

  it("reads rtl when there is no text at all, or the text cannot be read", async () => {
    expect(await readDirection(docOf([[]]))).toBe("rtl");
    const broken = { numPages: 1, getPage: async () => ({ getTextContent: () => Promise.reject(new Error("bad stream")) }) };
    expect(await readDirection(broken)).toBe("rtl");
  });
});
