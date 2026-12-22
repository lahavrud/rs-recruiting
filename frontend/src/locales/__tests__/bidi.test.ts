import { describe, expect, it } from "vitest";

import i18n from "@/i18n";

const LRI = "⁦";
const PDI = "⁩";

// "10 MB" in an RTL sentence splits into two runs at the space and shows as
// "MB 10". The templates wrap number + unit in an LTR isolate.
describe("number + unit strings", () => {
  it("isolates the resume size limit", () => {
    expect(i18n.t("publicJobs:application.fileHint", { maxSize: 10 })).toContain(
      `${LRI}10 MB${PDI}`,
    );
    expect(
      i18n.t("publicJobs:application.resumeErrors.fileTooBig", { maxSize: 10 }),
    ).toContain(`${LRI}10 MB${PDI}`);
  });

  it("isolates the uploaded file size", () => {
    expect(i18n.t("publicJobs:application.fileSizeBytes", { kb: "120" })).toBe(
      `${LRI}120 KB${PDI}`,
    );
  });
});
