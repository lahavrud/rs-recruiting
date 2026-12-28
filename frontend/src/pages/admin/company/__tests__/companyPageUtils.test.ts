import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";

import type { CompanyProfileRead } from "@/types/auth";
import type { CompanyPageJob } from "@/types/companies";
import { JobStatus } from "@/types/enums";

import {
  awaitsAdmin,
  contactName,
  detailsOf,
  detailsUpdate,
  nameMatches,
  orderJobs,
  saveFieldErrors,
} from "../companyPageUtils";

import type { TFunction } from "i18next";

const t = ((key: string) => key) as unknown as TFunction;

const profile = {
  id: 4,
  user_id: 9,
  name: "מגן אבטחה",
  logo_url: null,
  company_id: "123456789",
  address: "הרצל 1, תל אביב",
  contact_email: "dana@magen.co.il",
  contact_first_name: "דנה",
  contact_last_name: "לוי",
  contact_mobile_phone: "0501234567",
  contact_landline_phone: null,
} as unknown as CompanyProfileRead;

function refused(status: number, data: unknown = {}): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("x", "ERR", { headers }, null, { status, data, statusText: "", headers, config: { headers } });
}

describe("detailsUpdate", () => {
  it("sends only what changed, trimmed, and clears the landline as null", () => {
    const saved = detailsOf({ ...profile, contact_landline_phone: "03-5551234" } as CompanyProfileRead);
    expect(detailsUpdate(saved, saved)).toEqual({});
    expect(detailsUpdate(saved, { ...saved, name: "  מגן  ", contact_landline_phone: "" })).toEqual({
      name: "מגן",
      contact_landline_phone: null,
    });
    // Spaces alone are not a change.
    expect(detailsUpdate(saved, { ...saved, address: `${saved.address} ` })).toEqual({});
  });
});

describe("saveFieldErrors", () => {
  it("puts a 409 under the contact email", () => {
    expect(saveFieldErrors(t, refused(409))).toEqual({ contact_email: "admin:companyPage.details.emailTaken" });
  });

  it("maps a 422's fields to the form's own message, or a generic one, and ignores unknown fields", () => {
    const err = refused(422, {
      detail: [
        { loc: ["body", "contact_mobile_phone"], msg: "bad" },
        { loc: ["body", "address"], msg: "bad" },
        { loc: ["body", "something_else"], msg: "bad" },
      ],
    });
    expect(saveFieldErrors(t, err)).toEqual({
      contact_mobile_phone: "admin:companies.validation.mobile",
      address: "admin:companyPage.details.invalid",
    });
  });

  it("finds no field in a server error", () => {
    expect(saveFieldErrors(t, refused(500))).toEqual({});
    expect(saveFieldErrors(t, new Error("network"))).toEqual({});
  });
});

describe("orderJobs", () => {
  const job = (id: number, status: string, created: string) =>
    ({ id, title: `j${id}`, status, published_at: null, created_at: created }) as CompanyPageJob;

  it("puts published, then waiting, then closed jobs, newest first in each", () => {
    const ordered = orderJobs([
      job(1, JobStatus.CLOSED, "2026-12-20T00:00:00Z"),
      job(2, JobStatus.PUBLISHED, "2026-01-01T00:00:00Z"),
      job(3, JobStatus.PENDING_APPROVAL, "2026-12-01T00:00:00Z"),
      job(4, JobStatus.PUBLISHED, "2026-06-01T00:00:00Z"),
    ]);
    expect(ordered.map((j) => j.id)).toEqual([4, 2, 3, 1]);
  });
});

describe("nameMatches", () => {
  it("ignores outer and doubled spaces, nothing else", () => {
    expect(nameMatches(" מגן  אבטחה ", "מגן אבטחה")).toBe(true);
    expect(nameMatches("מגן", "מגן אבטחה")).toBe(false);
    expect(nameMatches("   ", "   ")).toBe(false);
  });
});

describe("awaitsAdmin and contactName", () => {
  it("waits on the admin only before approval or after the link expired", () => {
    expect(["awaiting_approval", "link_expired"].every((s) => awaitsAdmin(s as never))).toBe(true);
    expect(["no_account", "invited", "active"].some((s) => awaitsAdmin(s as never))).toBe(false);
  });

  it("joins the contact's names", () => {
    expect(contactName(profile)).toBe("דנה לוי");
    expect(contactName({ ...profile, contact_first_name: "", contact_last_name: "" } as CompanyProfileRead)).toBe("");
  });
});
