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

  it("keeps an English text with a Hebrew word left to right", () => {
    expect(proseDir("Lead the facilities team at our Tel Aviv (תל אביב) campus, across three buildings.")).toBe("ltr");
  });

  it("falls back to the page's right to left for empty text, digits or punctuation only", () => {
    expect(proseDir("")).toBe("rtl");
    expect(proseDir(null)).toBe("rtl");
    expect(proseDir("14,000–20,000 ₪ / 2027.")).toBe("rtl");
  });
});
