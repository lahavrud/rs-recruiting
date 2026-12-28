import { describe, expect, it } from "vitest";

import type { InviteTokenRead } from "@/types/invites";
import type { JobApplicationCounts } from "@/types/jobs";

import {
  inviteDatesKey,
  inviteExpiryLabel,
  isInviteExpired,
  matchesQuery,
  openJobsByCompany,
  readCompanySort,
  withoutReplacedInvites,
  writeCompanySort,
} from "../companiesUtils";

function job(over: Partial<JobApplicationCounts>): JobApplicationCounts {
  return {
    job_id: 1,
    title: "משרה",
    job_status: "PUBLISHED",
    company_id: 1,
    company_name: "חברה",
    counts: {},
    new_candidates: [],
    last_application_at: null,
    stale: false,
    ...over,
  };
}

describe("openJobsByCompany", () => {
  it("groups published jobs by company, most new candidates first, then by title", () => {
    const byCompany = openJobsByCompany([
      job({ job_id: 1, title: "ב", company_id: 1 }),
      job({ job_id: 2, title: "א", company_id: 1 }),
      job({
        job_id: 3,
        title: "ג",
        company_id: 1,
        counts: { PENDING_ADMIN_REVIEW: 2 },
      }),
      job({ job_id: 4, company_id: 2 }),
      job({ job_id: 5, company_id: 2, job_status: "CLOSED" }),
      job({ job_id: 6, company_id: 3, job_status: "PENDING_APPROVAL" }),
    ]);
    expect(byCompany.get(1)?.map((j) => j.job_id)).toEqual([3, 2, 1]);
    expect(byCompany.get(2)?.map((j) => j.job_id)).toEqual([4]);
    expect(byCompany.has(3)).toBe(false);
  });
});

describe("matchesQuery", () => {
  it("matches text case-insensitively, and everything for an empty query", () => {
    expect(matchesQuery("", ["x"])).toBe(true);
    expect(matchesQuery("SHIR", ["shira@test.com"])).toBe(true);
    expect(matchesQuery("אבטחה", ["מגן אבטחה"])).toBe(true);
    expect(matchesQuery("ניקיון", ["מגן אבטחה"])).toBe(false);
  });

  it("matches phones by digits, +972 as a leading 0, from four digits", () => {
    expect(matchesQuery("+972 54-123", [], ["054-1234567"])).toBe(true);
    expect(matchesQuery("0541234", [], ["+972 54 123 4567"])).toBe(true);
    expect(matchesQuery("054", [], ["054-1234567"])).toBe(false);
  });
});

// Invite links last two hours, so "בתוקף עד 27 בדצמבר 2026" said little.
describe("inviteExpiryLabel", () => {
  // Local times: the label is in the browser's zone.
  const now = new Date(2026, 11, 27, 1, 0);
  const at = (d: number, h: number, m: number) =>
    new Date(2026, 11, d, h, m).toISOString();

  it("is the time for a link that expires today", () => {
    expect(inviteExpiryLabel(at(27, 2, 53), now)).toBe("02:53");
  });

  it("is the date and the time for one still ahead on another day", () => {
    expect(inviteExpiryLabel(at(28, 0, 30), now)).toMatch(/^28 בדצמבר 2026, 00:30$/);
  });

  it("is the date alone for one long past", () => {
    expect(inviteExpiryLabel(at(20, 9, 0), now)).toBe("20 בדצמבר 2026");
  });
});

describe("isInviteExpired", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  it("is true once the expiry has passed, false before", () => {
    expect(isInviteExpired("2026-12-26T11:59:00Z", now)).toBe(true);
    expect(isInviteExpired("2026-12-26T12:01:00Z", now)).toBe(false);
  });
});

function invite(over: Partial<InviteTokenRead>): InviteTokenRead {
  return {
    id: 1,
    email: "hr@x.example.com",
    company_name: null,
    contact_first_name: null,
    contact_last_name: null,
    status: "PENDING",
    created_at: "2026-12-26T09:00:00Z",
    expires_at: "2026-12-26T13:00:00Z",
    created_by_admin_id: 1,
    ...over,
  } as InviteTokenRead;
}

describe("inviteDatesKey", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  it("says until when a live invite works, and when an expired one ran out", () => {
    expect(inviteDatesKey(invite({}), now)).toBe("admin:companiesList.inviteDates");
    expect(inviteDatesKey(invite({ expires_at: "2026-12-26T11:00:00Z" }), now)).toBe(
      "admin:companiesList.inviteDatesExpired",
    );
    expect(
      inviteDatesKey(
        invite({ status: "EXPIRED", expires_at: "2026-12-26T11:00:00Z" }),
        now,
      ),
    ).toBe("admin:companiesList.inviteDatesExpired");
  });
  it("says only when a used or revoked invite was sent", () => {
    const past = { expires_at: "2026-12-26T11:00:00Z" };
    expect(inviteDatesKey(invite({ status: "USED", ...past }), now)).toBe(
      "admin:companiesList.inviteDatesSent",
    );
    expect(inviteDatesKey(invite({ status: "REVOKED", ...past }), now)).toBe(
      "admin:companiesList.inviteDatesSent",
    );
  });
});

describe("withoutReplacedInvites", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  const fresh = invite({
    id: 3,
    email: "dana@x.example.com",
    created_at: "2026-12-26T11:30:00Z",
  });
  it("hides an expired invite once a later one went to the same address, whatever its case", () => {
    const swept = invite({
      id: 2,
      email: "Dana@X.example.com",
      status: "EXPIRED",
      expires_at: "2026-12-25T11:00:00Z",
    });
    const unswept = invite({
      id: 1,
      email: "dana@x.example.com",
      created_at: "2026-12-25T09:00:00Z",
      expires_at: "2026-12-25T11:00:00Z",
    });
    expect(
      withoutReplacedInvites([fresh, swept, unswept], now).map((i) => i.id),
    ).toEqual([3]);
  });
  it("keeps an expired invite nobody replaced, and older used or revoked ones", () => {
    const alone = invite({
      id: 4,
      email: "solo@x.example.com",
      status: "EXPIRED",
      expires_at: "2026-12-25T11:00:00Z",
    });
    const used = invite({
      id: 5,
      email: "dana@x.example.com",
      status: "USED",
      created_at: "2026-12-20T09:00:00Z",
    });
    const revoked = invite({
      id: 6,
      email: "dana@x.example.com",
      status: "REVOKED",
      created_at: "2026-12-21T09:00:00Z",
    });
    expect(
      withoutReplacedInvites([fresh, alone, used, revoked], now).map((i) => i.id),
    ).toEqual([3, 4, 5, 6]);
  });
});

describe("company sort in the URL", () => {
  const read = (qs: string) => readCompanySort(new URLSearchParams(qs));
  const write = (qs: string, sort: "name" | "joined", order: "asc" | "desc") => {
    const params = new URLSearchParams(qs);
    writeCompanySort(params, sort, order);
    return params.toString();
  };

  it("defaults to name A to Z, and ignores what it doesn't know", () => {
    expect(read("")).toEqual({ sort: "name", order: "asc" });
    expect(read("sort=bogus&order=sideways")).toEqual({ sort: "name", order: "asc" });
  });

  it("takes each sort's natural direction unless the URL says otherwise", () => {
    expect(read("sort=joined")).toEqual({ sort: "joined", order: "desc" });
    expect(read("sort=joined&order=asc")).toEqual({ sort: "joined", order: "asc" });
    expect(read("sort=name&order=desc")).toEqual({ sort: "name", order: "desc" });
  });

  it("writes only what differs, and keeps other params", () => {
    expect(write("x=1&sort=joined&order=asc", "name", "asc")).toBe("x=1");
    expect(write("", "joined", "desc")).toBe("sort=joined");
    expect(write("", "joined", "asc")).toBe("sort=joined&order=asc");
    expect(write("", "name", "desc")).toBe("sort=name&order=desc");
  });
});
