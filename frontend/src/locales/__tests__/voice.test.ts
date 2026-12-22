import { describe, expect, it } from "vitest";

import i18n from "@/i18n";

// The site speaks to visitors in the plural or impersonally ("אפשר לעדכן",
// "הגשת מועמדות"). These public and candidate labels were masculine singular
// imperatives ("הגש", "אשר", "התחבר"). Admin labels are out of scope here.
const MASCULINE_IMPERATIVE =
  /^(הגש|אשר|התחבר|שמור|מחק|קרא|עיין|פתח|הצג|חפש|הכנס|הזן|סגור)(\s|$)/;

const LABELS: [string, Record<string, unknown>?][] = [
  ["cookies:acceptAll"],
  ["cookies:savePreferences"],
  ["publicJobs:detail.applyNow"],
  ["publicJobs:application.applyFor"],
  ["publicJobs:application.browseMore"],
  ["publicJobs:application.privacyConsentReadFull"],
  ["publicJobs:application.termsConsentReadFull"],
  ["publicJobs:board.subtitle"],
  ["publicJobs:board.openFilters"],
  ["publicJobs:board.showResults", { count: 1 }],
  ["publicJobs:board.showResults", { count: 3 }],
  ["publicJobs:board.searchPlaceholder"],
  ["auth:login.subtitle"],
  ["auth:login.passwordPlaceholder"],
  ["auth:register.confirmPlaceholder"],
  ["auth:register.agreementClose"],
  ["candidate:profile.identity.save"],
  ["candidate:profile.autofill.save"],
  ["candidate:deleteConfirm.confirm"],
];

describe("public and candidate labels", () => {
  it.each(LABELS)("%s is not a masculine singular imperative", (key, options) => {
    const text = i18n.t(key, options);
    expect(text).not.toBe(key);
    expect(text).not.toMatch(MASCULINE_IMPERATIVE);
  });

  it("uses the reviewed wording for the three most visible ones", () => {
    expect(i18n.t("cookies:acceptAll")).toBe("אישור הכל");
    expect(i18n.t("publicJobs:detail.applyNow")).toBe("הגשת מועמדות");
    expect(i18n.t("auth:login.subtitle")).toBe("התחברות לחשבון");
  });
});
