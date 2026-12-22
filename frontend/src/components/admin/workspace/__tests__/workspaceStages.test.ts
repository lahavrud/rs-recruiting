import { describe, expect, it } from "vitest";

import i18n from "@/i18n";
import { ApplicationStatus } from "@/types/enums";

import {
  JOB_STAGES,
  stageLabelKey,
  stageOf,
  statusBadgeCls,
  statusLabelKey,
  WORKSPACE_STAGES,
} from "../workspaceStages";

const STATUSES = Object.values(ApplicationStatus);

describe("the stage map", () => {
  it.each(STATUSES)("puts %s in exactly one stage", (status) => {
    const owners = JOB_STAGES.filter((s) => s.statuses.includes(status));
    expect(owners).toHaveLength(1);
    expect(stageOf(status)).toBe(owners[0].key);
  });

  it.each(STATUSES)("gives %s a label and a colour, never a blank", (status) => {
    const key = statusLabelKey(status);
    expect(i18n.exists(key)).toBe(true);
    expect(i18n.t(key).trim()).not.toBe("");
    expect(statusBadgeCls(status)).toMatch(/\S/);
  });

  it.each(JOB_STAGES.map((s) => s.key))("names stage %s in both forms", (key) => {
    expect(i18n.exists(stageLabelKey(key))).toBe(true);
    expect(i18n.exists(stageLabelKey(key, "short"))).toBe(true);
  });

  it("keeps the home's stages first and in pipeline order", () => {
    expect(JOB_STAGES.slice(0, WORKSPACE_STAGES.length).map((s) => s.key)).toEqual(["new", "contact", "review", "company"]);
  });

  it("still labels a status this build does not know", () => {
    expect(stageOf("SOMETHING_NEW")).toBe("closed");
    expect(i18n.t(statusLabelKey("SOMETHING_NEW")).trim()).not.toBe("");
    expect(statusBadgeCls("SOMETHING_NEW")).toMatch(/\S/);
  });
});
