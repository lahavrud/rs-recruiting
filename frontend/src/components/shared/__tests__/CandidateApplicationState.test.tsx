/**
 * Candidates see one of four coarse states per application, each with a
 * one-line explanation on the detail page. The wording is fixed here so a
 * change to it is deliberate: it must stay impersonal and never hint at why
 * an application ended.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  ApplicationStateBadge,
  ApplicationStateSection,
} from "@/components/shared/CandidateApplicationState";
import i18n from "@/i18n";
import { CandidateApplicationState } from "@/types/enums";

const EXPECTED: Record<CandidateApplicationState, { label: string; note: string }> = {
  received: { label: "הוגשה", note: "ההגשה הגיעה אלינו ותיבדק בהקדם." },
  in_process: { label: "בתהליך", note: "המועמדות בבדיקה. נעדכן כשיהיה משהו חדש." },
  closed: {
    label: "הסתיימה",
    note: "תודה על ההגשה. התהליך במשרה הזו הסתיים, ואפשר להגיש למשרות נוספות.",
  },
  hired: { label: "נבחרת לתפקיד", note: "מזל טוב, ובהצלחה בתפקיד החדש." },
};

const STATES = Object.values(CandidateApplicationState);

describe("candidate application state", () => {
  it("has wording for every state the API can send", () => {
    expect(Object.keys(EXPECTED).sort()).toEqual([...STATES].sort());
  });

  it.each(STATES)("%s: the badge shows its label", (state) => {
    render(<ApplicationStateBadge state={state} />);
    expect(screen.getByText(EXPECTED[state].label)).toBeInTheDocument();
  });

  it.each(STATES)("%s: the detail section shows the label and explanation", (state) => {
    render(<ApplicationStateSection state={state} />);
    expect(screen.getByText(i18n.t("candidate:applications.state.eyebrow"))).toBeInTheDocument();
    expect(screen.getByText(EXPECTED[state].label)).toBeInTheDocument();
    expect(screen.getByText(EXPECTED[state].note)).toBeInTheDocument();
  });

  it.each(STATES)("%s: the wording never names a rejection or a slashed form", (state) => {
    const { container } = render(<ApplicationStateSection state={state} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/נדח|דחי|סירוב/);
    expect(text).not.toMatch(/\/ה|\/ת/);
  });
});
