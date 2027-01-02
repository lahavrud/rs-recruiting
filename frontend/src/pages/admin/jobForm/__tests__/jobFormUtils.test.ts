import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";

import i18n from "@/i18n";
import { JobStatus } from "@/types/enums";
import { JOB_TAG_MAX_LEN, type JobRead } from "@/types/jobs";

import {
  createPayload,
  emptyJobForm,
  jobFormOf,
  parseRequirements,
  parseSalary,
  parseTags,
  SALARY_MAX_DIGITS,
  serverFieldErrors,
  statusNoteKeys,
  updatePayload,
  validateJobForm,
  type JobFormValues,
} from "../jobFormUtils";

const t = i18n.t.bind(i18n);

const JOB = {
  id: 4,
  company_id: 9,
  company_name: "אקמה",
  title: "מנהל אחזקה",
  short_description: "אחזקת קמפוס",
  description: "תיאור מלא",
  requirements: [{ text: "ניסיון" }, { text: "רישיון" }, { text: "אנגלית" }],
  tags: ["רכב", "BMS"],
  is_featured: false,
  location: "חיפה",
  salary_min: 18000,
  salary_max: 25000,
  status: JobStatus.PUBLISHED,
} as unknown as JobRead;

function filled(over: Partial<JobFormValues> = {}): JobFormValues {
  return { ...jobFormOf(JOB), ...over };
}

describe("parsing", () => {
  it("reads one requirement per line, dropping blanks, pasted bullets and numbers", () => {
    expect(
      parseRequirements("• ניסיון\n\n- רישיון  \n2) אנגלית\n5+ שנות ניסיון"),
    ).toEqual(["ניסיון", "רישיון", "אנגלית", "5+ שנות ניסיון"]);
  });

  it("drops only real bullets: a numbered one needs a space after it, a dash or star too", () => {
    expect(parseRequirements("1. ניסיון\n2) רישיון\n- אנגלית\n• עברית\n* אקסל\n–\tתואר")).toEqual([
      "ניסיון",
      "רישיון",
      "אנגלית",
      "עברית",
      "אקסל",
      "תואר",
    ]);
  });

  it("keeps a number, a sign or emphasis that starts the requirement itself", () => {
    const lines = ["2.5 שנות ניסיון באחזקה", "3.5 שנות ניסיון", '12.000 ש"ח בונוס', "-5 דקות מהרכבת", "*חובה* תואר", "10) שנים"];
    // "10) שנים" is a numbered bullet (two digits, a parenthesis, a space): it goes.
    expect(parseRequirements(lines.join("\n"))).toEqual([
      "2.5 שנות ניסיון באחזקה",
      "3.5 שנות ניסיון",
      '12.000 ש"ח בונוס',
      "-5 דקות מהרכבת",
      "*חובה* תואר",
      "שנים",
    ]);
  });

  it("drops a line that is only a bullet marker, or empty once its bullet goes", () => {
    const lines = ["ניסיון", "-", "•", " - ", "*", "–", "1.", "2)", "•  ", "רישיון", "*  "];
    expect(parseRequirements(lines.join("\n"))).toEqual(["ניסיון", "רישיון"]);
  });

  it("reads comma-separated tags, trimmed, each kept once whatever its case", () => {
    expect(parseTags(" רכב , BMS,, bms ,קרן השתלמות")).toEqual([
      "רכב",
      "BMS",
      "קרן השתלמות",
    ]);
  });

  it("reads a salary typed with separators or a shekel sign, and refuses letters", () => {
    expect(parseSalary("25,000")).toBe(JOB.salary_max);
    expect(parseSalary("₪ 18 000")).toBe(JOB.salary_min);
    expect(parseSalary("25.000")).toBe(JOB.salary_max);
    expect(parseSalary("1,250,000")).toBe(parseSalary("1250000"));
    expect(parseSalary("1250000")).not.toBeNull();
    expect(parseSalary("20k")).toBeNull();
    expect(parseSalary("")).toBeNull();
  });
});

describe("salary", () => {
  it("refuses a decimal instead of misreading it (22.5 is not 225)", () => {
    for (const typed of ["22.5", "22,5", "22,000.50", "18000.00", "1,23", "12,34,567"]) {
      expect(parseSalary(typed), typed).toBeNull();
      expect(validateJobForm(filled({ salary_min: typed }), t, { isCreate: false }).salary_min, typed).toBe(
        t("admin:jobs.form.errors.salaryNumber"),
      );
    }
  });

  it("refuses more than seven digits, the cap the field promises", () => {
    expect(validateJobForm(filled({ salary_max: "9,999,999" }), t, { isCreate: false })).toEqual({});
    expect(validateJobForm(filled({ salary_max: "10,000,000" }), t, { isCreate: false }).salary_max).toBe(
      t("admin:jobs.form.errors.salaryTooLarge", { max: SALARY_MAX_DIGITS }),
    );
  });
});

describe("validateJobForm", () => {
  it("passes a complete job", () => {
    expect(validateJobForm(filled(), t, { isCreate: true })).toEqual({});
  });

  it("asks for the company only when creating", () => {
    const values = filled({ company_id: null });
    expect(validateJobForm(values, t, { isCreate: true }).company_id).toBe(
      t("admin:jobs.form.errors.company"),
    );
    expect(validateJobForm(values, t, { isCreate: false }).company_id).toBeUndefined();
  });

  it("refuses an empty form field by field", () => {
    const e = validateJobForm(emptyJobForm(), t, { isCreate: true });
    expect(Object.keys(e).sort()).toEqual(
      [
        "company_id",
        "description",
        "location",
        "requirements",
        "salary_max",
        "salary_min",
        "short_description",
        "title",
      ].sort(),
    );
  });

  it("refuses a maximum under the minimum, and accepts them equal (the server's min ≤ max)", () => {
    expect(
      validateJobForm(filled({ salary_min: "20000", salary_max: "15000" }), t, {
        isCreate: false,
      }).salary_max,
    ).toBe(t("admin:jobs.form.errors.salaryOrder"));
    expect(
      validateJobForm(filled({ salary_min: "20000", salary_max: "20000" }), t, {
        isCreate: false,
      }),
    ).toEqual({});
  });

  it("holds the requirements to 3–15 lines of at most 200 characters, naming the long one", () => {
    expect(
      validateJobForm(filled({ requirements: "א\nב" }), t, { isCreate: false })
        .requirements,
    ).toBe(t("common:validation.requirementsMin", { min: 3 }));
    const many = Array.from({ length: 16 }, (_, i) => `דרישה ${i}`).join("\n");
    expect(
      validateJobForm(filled({ requirements: many }), t, { isCreate: false })
        .requirements,
    ).toBe(t("admin:jobs.form.errors.requirementsMax", { max: 15 }));
    const long = `א\nב\n${"x".repeat(201)}`;
    expect(
      validateJobForm(filled({ requirements: long }), t, { isCreate: false })
        .requirements,
    ).toBe(t("admin:jobs.form.errors.requirementTooLong", { n: 3, max: 200 }));
  });

  it("holds the tags to six of at most 30 characters", () => {
    expect(
      validateJobForm(filled({ tags: "a,b,c,d,e,f,g" }), t, { isCreate: false }).tags,
    ).toBe(t("admin:jobs.form.errors.tagsMax", { max: 6 }));
    expect(
      validateJobForm(filled({ tags: "x".repeat(JOB_TAG_MAX_LEN + 1) }), t, { isCreate: false }).tags,
    ).toContain("x".repeat(JOB_TAG_MAX_LEN + 1));
  });
});

describe("payloads", () => {
  it("builds the create body the endpoint takes (JobAdminCreate)", () => {
    const values = filled({
      company_id: 3,
      title: "  מנהל נכסים ",
      requirements: "• ניסיון\nרישיון\n\nאנגלית",
      tags: "רכב, רכב",
      salary_min: "15,000",
      salary_max: "20000",
      status: JobStatus.PENDING_APPROVAL,
      is_featured: true,
    });
    expect(createPayload(values)).toEqual({
      company_id: 3,
      title: "מנהל נכסים",
      location: "חיפה",
      salary_min: 15000,
      salary_max: 20000,
      short_description: "אחזקת קמפוס",
      description: "תיאור מלא",
      requirements: [{ text: "ניסיון" }, { text: "רישיון" }, { text: "אנגלית" }],
      tags: ["רכב"],
      status: JobStatus.PENDING_APPROVAL,
      is_featured: true,
    });
  });

  it("sends only what changed on an edit, and nothing for whitespace", () => {
    const saved = jobFormOf(JOB);
    expect(updatePayload(saved, { ...saved, title: "מנהל אחזקה " })).toEqual({});
    expect(
      updatePayload(saved, { ...saved, status: JobStatus.CLOSED, is_featured: true }),
    ).toEqual({
      status: JobStatus.CLOSED,
      is_featured: true,
    });
    expect(
      updatePayload(saved, { ...saved, requirements: "ניסיון\nרישיון\nאנגלית\nעברית" }),
    ).toEqual({
      requirements: [
        { text: "ניסיון" },
        { text: "רישיון" },
        { text: "אנגלית" },
        { text: "עברית" },
      ],
    });
  });

  it("sends both salary bounds when either changes, so the server checks the pair", () => {
    const saved = jobFormOf(JOB);
    expect(updatePayload(saved, { ...saved, salary_max: "30000" })).toEqual({
      salary_min: 18000,
      salary_max: 30000,
    });
  });
});

describe("serverFieldErrors", () => {
  function http422(detail: unknown) {
    const headers = new AxiosHeaders();
    return new AxiosError("fail", "ERR", undefined, undefined, {
      status: 422,
      statusText: "",
      headers,
      config: { headers },
      data: { detail },
    });
  }

  it("pins a 422 on the fields its loc names, a requirement item on the requirements", () => {
    const errors = serverFieldErrors(
      http422([
        { loc: ["body", "requirements", 1, "text"] },
        { loc: ["body", "title"] },
        { loc: ["body"] },
      ]),
      t,
    );
    expect(errors).toEqual({
      requirements: t("admin:jobs.form.errors.rejected"),
      title: t("admin:jobs.form.errors.rejected"),
    });
  });

  it("is empty for a failure that names no field", () => {
    expect(serverFieldErrors(new Error("network"), t)).toEqual({});
  });
});

describe("statusNoteKeys", () => {
  it("says what a status change does, and nothing when it is unchanged", () => {
    expect(statusNoteKeys(JobStatus.PUBLISHED, JobStatus.PUBLISHED)).toEqual([]);
    expect(statusNoteKeys(JobStatus.PUBLISHED, JobStatus.CLOSED)).toEqual([
      "admin:jobs.form.statusNotes.close",
    ]);
    expect(statusNoteKeys(JobStatus.CLOSED, JobStatus.PUBLISHED)).toEqual([
      "admin:jobs.form.statusNotes.reopen",
    ]);
    // A waiting job changed here: no email to the company, unlike the job page's buttons.
    expect(statusNoteKeys(JobStatus.PENDING_APPROVAL, JobStatus.PUBLISHED)).toEqual([
      "admin:jobs.form.statusNotes.publish",
      "admin:jobs.form.statusNotes.noCompanyEmail",
    ]);
    expect(statusNoteKeys(null, JobStatus.PUBLISHED)).toEqual([]);
    expect(statusNoteKeys(null, JobStatus.PENDING_APPROVAL)).toEqual([
      "admin:jobs.form.statusNotes.createPending",
    ]);
  });

  it("has a Hebrew string for every note", () => {
    for (const [from, to] of [
      [JobStatus.PUBLISHED, JobStatus.CLOSED],
      [JobStatus.CLOSED, JobStatus.PUBLISHED],
      [JobStatus.PENDING_APPROVAL, JobStatus.PUBLISHED],
      [JobStatus.PUBLISHED, JobStatus.PENDING_APPROVAL],
      [null, JobStatus.PENDING_APPROVAL],
      [null, JobStatus.CLOSED],
    ] as const) {
      for (const key of statusNoteKeys(from, to))
        expect(t(key)).not.toBe(key.split(":")[1]);
    }
  });
});
