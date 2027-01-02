import { describe, expect, it } from "vitest";

import i18n from "@/i18n";

import { CONTACT_ORDER, openingMessage, whatsappHref } from "../contactUtils";

const t = i18n.getFixedT("he", "admin");

/** The text a wa.me link will type into the chat, read back the way a browser would. */
const textOf = (href: string | null) => new URL(href ?? "").searchParams.get("text");

describe("the WhatsApp opening message", () => {
  it("greets by first name and names the job when there is one", () => {
    expect(openingMessage(t, { name: "דנה לוי", jobTitle: "מנהלת אחזקה" })).toBe(
      "היי דנה, כאן RS Recruiting בנוגע למשרת מנהלת אחזקה. יש לך כמה דקות לשיחה קצרה?",
    );
  });

  it("is a plain greeting where no job is in context", () => {
    expect(openingMessage(t, { name: "דנה לוי" })).toBe("היי דנה, כאן RS Recruiting.");
    expect(openingMessage(t, { name: "דנה לוי", jobTitle: "  " })).toBe(
      "היי דנה, כאן RS Recruiting.",
    );
  });

  it("leaves no gap in the sentence when the name is missing or blank", () => {
    for (const name of [null, undefined, "", "   "]) {
      expect(openingMessage(t, { name, jobTitle: "טכנאי מיזוג" })).toBe(
        "היי, כאן RS Recruiting בנוגע למשרת טכנאי מיזוג. יש לך כמה דקות לשיחה קצרה?",
      );
      expect(openingMessage(t, { name })).toBe("היי, כאן RS Recruiting.");
    }
  });

  it("takes the first name from a name with extra spaces, and trims the job title", () => {
    expect(
      openingMessage(t, { name: "  נועה   בר כהן ", jobTitle: " רכז/ת תחזוקה " }),
    ).toBe(
      "היי נועה, כאן RS Recruiting בנוגע למשרת רכז/ת תחזוקה. יש לך כמה דקות לשיחה קצרה?",
    );
  });

  it("keeps characters HTML would escape as they are (it's a chat, not markup)", () => {
    expect(openingMessage(t, { name: "דנה", jobTitle: "R&D <מעבדה>" })).toContain(
      "בנוגע למשרת R&D <מעבדה>.",
    );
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
      "היי דנה, כאן RS Recruiting בנוגע למשרת מנהלת אחזקה. יש לך כמה דקות לשיחה קצרה?";
    const href = whatsappHref("0501234567", text);
    expect(href).toBe(`https://wa.me/972501234567?text=${encodeURIComponent(text)}`);
    expect(href).not.toMatch(/[\s֐-׿]/);
    expect(href).toContain("%20");
    expect(href).toContain("%D7%94%D7%99%D7%99"); // "היי"
    expect(textOf(href)).toBe(text);
  });

  it("doesn't let a job title's &, #, ? or + cut the message short or add a parameter", () => {
    const text = "היי, כאן RS Recruiting בנוגע למשרת R&D #2 + QA? 100%";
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
