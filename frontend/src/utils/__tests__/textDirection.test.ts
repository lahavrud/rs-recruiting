import { describe, expect, it } from "vitest";

import { proseDir } from "@/utils/textDirection";

describe("proseDir", () => {
  it("reads Hebrew right to left", () => {
    expect(proseDir("דרוש/ה מנהל/ת מתקנים לקמפוס בתל אביב.")).toBe("rtl");
  });

  it("reads English left to right", () => {
    expect(proseDir("Run the day-to-day operations of a 40,000 m2 campus.\n- Own the budget.")).toBe("ltr");
  });

  it("keeps a Hebrew text that opens with a Latin name right to left", () => {
    expect(proseDir("Acme Facilities Co. מגייסת מנהל/ת אחזקה לקמפוס החדש שלה בפתח תקווה.")).toBe("rtl");
  });

  // Hebrew has no vowel letters, so its words are short: a few English words can outnumber it.
  it.each([
    ["a short Hebrew line naming a long English company", "Acme Facilities Management Ltd. מגייסת טכנאי/ת."],
    ["a Hebrew line that ends with an English name", "מנהל/ת IT ל-Acme Facilities Co."],
    ["a Hebrew line of tech terms", "ניסיון עם AutoCAD, Revit, BIM, HVAC, PLC ו-SCADA."],
    ["a Hebrew line with a long URL", "משרה מלאה, פרטים נוספים ב- https://careers.acmefacilities.example.com/jobs"],
    ["a Hebrew line with an email address", "קורות חיים ל- recruitment.team@acmefacilities.example.com"],
    ["a pointed (niqqud) Hebrew line with an English name", "דָּרוּשׁ מְנַהֵל Acme Facilities Co."],
  ])("keeps %s right to left", (_, text) => {
    expect(proseDir(text)).toBe("rtl");
  });

  it("keeps an English text with a Hebrew place name left to right", () => {
    expect(proseDir("Lead the facilities team at our Tel Aviv (תל אביב) campus, across three buildings.")).toBe("ltr");
  });

  it("leaves a short English sentence with a long Hebrew name right to left, as the page reads", () => {
    // The documented trade: mixed text keeps the page's direction, as before proseDir.
    expect(proseDir('Facilities Manager at אחזקה כוללת בע"מ.')).toBe("rtl");
  });

  it("falls back to the page's right to left for empty text, digits or punctuation only", () => {
    expect(proseDir("")).toBe("rtl");
    expect(proseDir(null)).toBe("rtl");
    expect(proseDir("14,000–20,000 ₪ / 2027.")).toBe("rtl");
  });
});
