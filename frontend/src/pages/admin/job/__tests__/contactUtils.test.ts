import { describe, expect, it } from "vitest";

import i18n from "@/i18n";

import { CONTACT_ORDER, openingMessage, whatsappHref } from "../contactUtils";

const t = i18n.getFixedT("he", "admin");

/** The text a wa.me link will type into the chat, read back the way a browser would. */
const textOf = (href: string | null) => new URL(href ?? "").searchParams.get("text");

const CALL = "יש לך כמה דקות לשיחה קצרה?";

describe("the WhatsApp opening message, to a candidate", () => {
  const candidate = (name?: string | null, jobTitle?: string | null) =>
    openingMessage(t, { audience: "candidate", name, jobTitle });

  it("greets by first name and says why RS is writing: their application to the job", () => {
    expect(candidate("דנה לוי", "מנהלת אחזקה")).toBe(
      `היי דנה, כאן RS Recruiting בנוגע למועמדות שלך למשרת מנהלת אחזקה. ${CALL}`,
    );
  });

  it("is a short greeting where no job is in context", () => {
    expect(candidate("דנה לוי")).toBe("היי דנה, כאן RS Recruiting.");
    expect(candidate("דנה לוי", "  ")).toBe("היי דנה, כאן RS Recruiting.");
  });

  it("leaves no gap in the sentence when the name is missing or blank", () => {
    for (const name of [null, undefined, "", "   "]) {
      expect(candidate(name, "טכנאי מיזוג")).toBe(
        `היי, כאן RS Recruiting בנוגע למועמדות שלך למשרת טכנאי מיזוג. ${CALL}`,
      );
      expect(candidate(name)).toBe("היי, כאן RS Recruiting.");
    }
  });

  it("takes the first name from a name with extra spaces, and trims the job title", () => {
    expect(candidate("  נועה   בר כהן ", " רכז/ת תחזוקה ")).toBe(
      `היי נועה, כאן RS Recruiting בנוגע למועמדות שלך למשרת רכז/ת תחזוקה. ${CALL}`,
    );
  });

  it("keeps characters HTML would escape as they are (it's a chat, not markup)", () => {
    expect(candidate("דנה", "R&D <מעבדה>")).toContain("למשרת R&D <מעבדה>.");
  });
});

describe("the WhatsApp opening message, to a company's contact person", () => {
  const company = (name?: string | null, jobTitle?: string | null) =>
    openingMessage(t, { audience: "company", name, jobTitle });

  it("greets more formally (שלום) and names the company's job, not an application", () => {
    expect(company("תומר אזולאי", "מהנדס מערכות בניין")).toBe(
      `שלום תומר, כאן RS Recruiting בנוגע למשרת מהנדס מערכות בניין. ${CALL}`,
    );
    expect(company("תומר אזולאי", "מהנדס מערכות בניין")).not.toContain("מועמדות");
  });

  it("is a short greeting where no job is in context", () => {
    expect(company("תומר אזולאי")).toBe("שלום תומר, כאן RS Recruiting.");
  });

  it("leaves no gap in the sentence when the name is missing or blank", () => {
    for (const name of [null, undefined, "", "   "]) {
      expect(company(name, "רכזת גיוס")).toBe(`שלום, כאן RS Recruiting בנוגע למשרת רכזת גיוס. ${CALL}`);
      expect(company(name)).toBe("שלום, כאן RS Recruiting.");
    }
  });
});

describe("every template", () => {
  it("has a sentence with no stray gap or doubled space, in every audience and form", () => {
    for (const audience of ["candidate", "company"] as const) {
      for (const name of ["דנה", ""]) {
        for (const jobTitle of ["מנהל אחזקה", ""]) {
          const text = openingMessage(t, { audience, name, jobTitle });
          expect(text).not.toMatch(/ {2}| ,| \.|\{\{|^ | $/);
          expect(text).toMatch(/^(היי|שלום)[ ,]/);
        }
      }
    }
  });
});

describe("whatsappHref", () => {
  it("keeps the number normalisation of wa.me (Israeli to international digits)", () => {
    expect(whatsappHref("050-123 4567")).toBe("https://wa.me/972501234567");
    expect(whatsappHref("+972 50 123 4567")).toBe("https://wa.me/972501234567");
    expect(whatsappHref("050-123 4567", "היי")).toMatch(
      /^https:\/\/wa\.me\/972501234567\?text=/,
    );
  });

  it("has no link without a number, message or not", () => {
    expect(whatsappHref(null, "היי")).toBeNull();
    expect(whatsappHref("", "היי")).toBeNull();
    expect(whatsappHref("אין")).toBeNull();
  });

  it("encodes the whole message, Hebrew and spaces included, so it arrives as written", () => {
    const text =
      "היי דנה, כאן RS Recruiting בנוגע למועמדות שלך למשרת מנהלת אחזקה. יש לך כמה דקות לשיחה קצרה?";
    const href = whatsappHref("0501234567", text);
    expect(href).toBe(`https://wa.me/972501234567?text=${encodeURIComponent(text)}`);
    expect(href).not.toMatch(/[\s֐-׿]/);
    expect(href).toContain("%20");
    expect(href).toContain("%D7%94%D7%99%D7%99"); // "היי"
    expect(textOf(href)).toBe(text);
  });

  it("doesn't let a job title's &, #, ? or + cut the message short or add a parameter", () => {
    const text = "שלום, כאן RS Recruiting בנוגע למשרת R&D #2 + QA? 100%";
    const href = whatsappHref("0501234567", text);
    expect(textOf(href)).toBe(text);
    expect(new URL(href ?? "").searchParams.size).toBe(1);
    expect(new URL(href ?? "").hash).toBe("");
  });

  it("carries a line break as %0A", () => {
    expect(whatsappHref("0501234567", "שורה\nשנייה")).toContain("%0A");
  });

  it("leaves the link bare with no message", () => {
    expect(whatsappHref("0501234567", "")).toBe("https://wa.me/972501234567");
  });
});

describe("CONTACT_ORDER", () => {
  it("is WhatsApp, call, mail, then LinkedIn: the order the admin reaches people in", () => {
    expect(CONTACT_ORDER).toEqual(["whatsapp", "phone", "email", "linkedin"]);
  });
});
