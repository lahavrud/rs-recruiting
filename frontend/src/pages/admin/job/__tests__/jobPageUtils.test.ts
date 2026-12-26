import { describe, expect, it } from "vitest";

import { stageOf } from "@/components/admin/workspace/workspaceStages";
import { ApplicationStatus } from "@/types/enums";

import {
  actionsFor,
  approvalErrorKeyFor,
  askKeyFor,
  errorKeyFor,
  isNoAccountError,
  isRetryable,
  nextAfter,
  telHref,
  whatsappNumber,
} from "../jobPageUtils";
import { stageFromParam } from "../jobStages";

describe("stages", () => {
  it("maps every status to a stage, terminal ones to closed", () => {
    expect(stageOf(ApplicationStatus.PENDING_CONTACT)).toBe("contact");
    expect(stageOf(ApplicationStatus.IN_ADMIN_REVIEW)).toBe("review");
    expect(stageOf(ApplicationStatus.OFFER)).toBe("company");
    expect(stageOf(ApplicationStatus.REJECTED_BY_ADMIN)).toBe("closed");
    expect(stageOf(ApplicationStatus.HIRED)).toBe("closed");
  });
  it("reads a status or a stage from the ?stage param", () => {
    expect(stageFromParam("IN_ADMIN_REVIEW")).toBe("review");
    expect(stageFromParam("closed")).toBe("closed");
    expect(stageFromParam("nonsense")).toBeNull();
  });
});

describe("actionsFor", () => {
  it("walks new -> contact -> review -> company", () => {
    expect(actionsFor(ApplicationStatus.PENDING_ADMIN_REVIEW).primary?.to).toBe(ApplicationStatus.PENDING_CONTACT);
    expect(actionsFor(ApplicationStatus.PENDING_CONTACT).primary?.to).toBe(ApplicationStatus.IN_ADMIN_REVIEW);
    expect(actionsFor(ApplicationStatus.IN_ADMIN_REVIEW).primary?.to).toBe(ApplicationStatus.APPROVED_BY_ADMIN);
  });
  it("only offers decline before the company has the candidate", () => {
    expect(actionsFor(ApplicationStatus.IN_ADMIN_REVIEW).canDecline).toBe(true);
    expect(actionsFor(ApplicationStatus.OFFER).canDecline).toBe(false);
    expect(actionsFor(ApplicationStatus.OFFER).companyDrop?.to).toBe(ApplicationStatus.REJECTED_BY_COMPANY);
  });
  it("has no action on a closed application, and asks nothing", () => {
    expect(actionsFor(ApplicationStatus.REJECTED_BY_ADMIN).primary).toBeUndefined();
    expect(askKeyFor(ApplicationStatus.REJECTED_BY_ADMIN)).toBe("closed");
    expect(askKeyFor(ApplicationStatus.HIRED)).toBe("HIRED");
  });
  it("reopens a decline at the start of the stage it came from, and nothing else that is closed", () => {
    expect(actionsFor(ApplicationStatus.REJECTED_BY_ADMIN).reopen?.to).toBe(ApplicationStatus.PENDING_ADMIN_REVIEW);
    expect(actionsFor(ApplicationStatus.REJECTED_BY_COMPANY).reopen?.to).toBe(ApplicationStatus.APPROVED_BY_ADMIN);
    for (const s of [ApplicationStatus.WITHDRAWN, ApplicationStatus.HIRED, ApplicationStatus.JOB_CLOSED, ApplicationStatus.OFFER]) {
      expect(actionsFor(s).reopen).toBeUndefined();
    }
  });
});

describe("helpers", () => {
  it("nextAfter prefers the one that takes the place, else the previous", () => {
    const l = [{ id: 1 }, { id: 2 }, { id: 3 }] as never[];
    expect(nextAfter(l, 1)?.id).toBe(2);
    expect(nextAfter(l, 3)?.id).toBe(2);
    expect(nextAfter([{ id: 1 }] as never[], 1)).toBeNull();
  });
  it("maps errors to i18n keys, never raw detail", () => {
    const err = (status: number, detail?: string) =>
      Object.assign(new Error("x"), { isAxiosError: true, response: { status, data: { detail } } });
    expect(errorKeyFor(new Error("x"))).toBe("generic");
    expect(errorKeyFor(err(409, "application_status_conflict"))).toBe("changed");
    expect(errorKeyFor(err(409, "application_not_editable"))).toBe("notAllowed");
    expect(isRetryable(errorKeyFor(err(409, "application_status_conflict")))).toBe(false);
  });
  it("maps job approval errors: 400 means the job was already decided", () => {
    const err = (status: number) => Object.assign(new Error("x"), { isAxiosError: true, response: { status } });
    expect(approvalErrorKeyFor(err(400))).toBe("notPending");
    expect(approvalErrorKeyFor(err(404))).toBe("notFound");
    expect(approvalErrorKeyFor(err(429))).toBe("tooMany");
    expect(approvalErrorKeyFor(new Error("x"))).toBe("generic");
  });
  it("tells a refused send to a company with no account from any other 409", () => {
    const err = (status: number, detail: string) =>
      Object.assign(new Error("x"), { isAxiosError: true, response: { status, data: { detail } } });
    expect(isNoAccountError(err(409, "company_has_no_account"))).toBe(true);
    expect(isNoAccountError(err(409, "application_status_conflict"))).toBe(false);
    expect(isNoAccountError(err(400, "company_has_no_account"))).toBe(false);
    expect(isNoAccountError(new Error("x"))).toBe(false);
  });
  it("builds a tel: href from digits only, keeping a leading +", () => {
    expect(telHref("052-765 4321")).toBe("tel:0527654321");
    expect(telHref(" +972 (52) 765-4321 ")).toBe("tel:+972527654321");
    expect(telHref("—")).toBeNull();
    expect(telHref(null)).toBeNull();
  });
  it("builds a wa.me number from an Israeli mobile", () => {
    expect(whatsappNumber("050-123 4567")).toBe("972501234567");
    expect(whatsappNumber("+972501234567")).toBe("972501234567");
    expect(whatsappNumber(null)).toBeNull();
  });
});
