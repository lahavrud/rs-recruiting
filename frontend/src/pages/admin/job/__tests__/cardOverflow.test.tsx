import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import { JOB_DESK_CLS } from "@/components/admin/workspace/jobLayout";
import i18n from "@/i18n";
import AnswersLine from "@/pages/admin/job/components/AnswersLine";
import ContactIcons from "@/pages/admin/job/components/ContactIcons";
import type { ApplicationWithDetails } from "@/types/candidates";

/**
 * The candidate's page must not scroll sideways (Lahav, 2026-12-26). jsdom has no
 * layout, so these pin the structure that keeps it inside the desk; the widths
 * were measured in Chromium at 400 to 1920px.
 */
/** Salary, strength, service, growth. */
const ANSWERS = 4;
const LONG = "SecurityOperationsCenter_ResponseTimeImprovementProgram_2023_FINAL_v7_approved_by_management.pdf";

function app(phone: string | null): ApplicationWithDetails {
  return {
    id: 1,
    job_id: 7,
    candidate_id: 10,
    status: "PENDING_ADMIN_REVIEW",
    created_at: "2026-12-10T08:00:00Z",
    updated_at: "2026-12-10T08:00:00Z",
    admin_notes: null,
    salary_expectations: `22,000 ${LONG}`,
    service_concept: LONG,
    strength: "רגוע תחת לחץ",
    growth_area: null,
    pushed_by_admin_id: null,
    candidate: {
      id: 10,
      full_name: "דנה אחת",
      email: "dana@example.com",
      phone,
      linkedin_url: "https://www.linkedin.com/in/dana",
      resume_path: null,
      resume_summary: null,
    },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

const tipOf = (link: HTMLElement) => link.querySelector("span[aria-hidden='true']");
const contact = (key: string) => new RegExp(`^${i18n.t(`admin:jobPage.contact.${key}`)}:`);

describe("the candidate's page stays inside the desk", () => {
  it("the desk's padding is the room for the page's bleeds: 16px wide (the pinned decision's -mx-4), 12px bled and padded back below", () => {
    const cls = JOB_DESK_CLS.split(" ");
    expect(cls).toEqual(expect.arrayContaining(["wide:px-4", "max-wide:-mx-3", "max-wide:px-3"]));
  });

  it("the last contact icon's tip opens inward from the end edge; the others stay centred", () => {
    render(<ContactIcons app={app("0501234567")} />);
    expect(tipOf(screen.getByRole("link", { name: contact("phone") }))).toHaveClass("end-0");
    for (const key of ["linkedin", "email", "whatsapp"]) {
      expect(tipOf(screen.getByRole("link", { name: contact(key) }))).not.toHaveClass("end-0");
    }
  });

  it("with no phone, email is the last icon and its tip opens inward", () => {
    render(<ContactIcons app={app(null)} />);
    expect(screen.queryByRole("link", { name: contact("phone") })).toBeNull();
    expect(tipOf(screen.getByRole("link", { name: contact("email") }))).toHaveClass("end-0");
  });

  it("answers break a long unbroken word or URL, in the line and in the full list", () => {
    const { container } = render(<AnswersLine app={app(null)} />);
    const summaryAnswer = container.querySelector("summary b")?.parentElement;
    expect(summaryAnswer).toHaveClass("wrap-anywhere");
    const answers = container.querySelectorAll("dd");
    expect(answers).toHaveLength(ANSWERS);
    answers.forEach((dd) => expect(dd).toHaveClass("wrap-anywhere"));
  });
});
