import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import AnswersLine from "@/pages/admin/job/components/AnswersLine";
import ContactIcons from "@/pages/admin/job/components/ContactIcons";
import JobPreview from "@/pages/admin/job/components/JobPreview";
import type { ApplicationWithDetails } from "@/types/candidates";
import type { JobRead } from "@/types/jobs";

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
    },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

const tipOf = (link: HTMLElement) => link.querySelector("span[aria-hidden='true']");
const contact = (key: string) => new RegExp(`^${i18n.t(`admin:jobPage.contact.${key}`)}:`);

describe("the candidate's page stays inside the desk", () => {
  // Wide, the icons end at the desk's end edge; on a phone they start at the start edge.
  const WIDE_END = "wide:end-0";
  const NARROW_START = "max-wide:start-0";
  const tip = (key: string) => tipOf(screen.getByRole("link", { name: contact(key) }));

  it("the last contact icon's tip opens inward from the end edge when wide; the others stay centred", () => {
    render(<ContactIcons app={app("0501234567")} />);
    expect(tip("linkedin")).toHaveClass(WIDE_END);
    expect(tip("whatsapp")).toHaveClass(NARROW_START);
    for (const key of ["whatsapp", "phone", "email"]) expect(tip(key)).not.toHaveClass(WIDE_END);
    for (const key of ["phone", "email", "linkedin"]) expect(tip(key)).not.toHaveClass(NARROW_START);
    expect(tip("linkedin")).not.toHaveClass("end-0");
  });

  it("with no LinkedIn, email is the last icon and its tip opens inward", () => {
    render(<ContactIcons app={{ ...app(null), candidate: { ...app(null).candidate, linkedin_url: null } }} />);
    expect(screen.queryByRole("link", { name: contact("linkedin") })).toBeNull();
    expect(tip("email")).toHaveClass(WIDE_END);
  });

  it("answers break a long unbroken word or URL, in the line and in the full list", () => {
    const { container } = render(<AnswersLine app={app(null)} />);
    const summaryAnswer = container.querySelector("summary b")?.parentElement;
    expect(summaryAnswer).toHaveClass("wrap-anywhere");
    const answers = container.querySelectorAll("dd");
    expect(answers).toHaveLength(ANSWERS);
    answers.forEach((dd) => expect(dd).toHaveClass("wrap-anywhere"));
  });

  it("a job awaiting approval breaks a long URL or token in its company-written text", () => {
    const job = {
      id: 9,
      title: "רכזת גיוס",
      location: "פארק_ההייטק_קריית_עתידים_בניין_4_קומה_7",
      company_id: 1,
      status: "PENDING_APPROVAL",
      short_description: `פרטים: https://careers.example.co.il/${LONG}`,
      description: `טופס מועמדות: https://forms.example.com/${LONG}`,
      requirements: [{ text: LONG }, { text: "עברית ואנגלית" }],
      tags: [],
      salary_min: null,
      salary_max: null,
    } as unknown as JobRead;
    render(<JobPreview job={job} />);
    expect(screen.getByText(job.short_description)).toHaveClass("wrap-anywhere");
    expect(screen.getByText(job.description)).toHaveClass("wrap-anywhere");
    expect(screen.getByText(job.location)).toHaveClass("wrap-anywhere");
    // Each requirement is its own direction (dir="auto", so an English one keeps its period at its end) inside a wrapping item.
    for (const req of job.requirements) {
      expect(screen.getByText(req.text)).toHaveAttribute("dir", "auto");
      expect(screen.getByText(req.text).parentElement).toHaveClass("wrap-anywhere");
    }
  });

  it("sets the summary's and description's direction on the paragraph, by the script most of their letters are in", () => {
    const base = { id: 4, title: "x", location: "תל אביב", company_id: 1, status: "PENDING_APPROVAL", requirements: [], tags: [], salary_min: null, salary_max: null };
    const english = {
      ...base,
      short_description: "Own the technical systems of a new office tower.",
      description: "Responsibilities:\n- Plan preventive maintenance.\n- Work with contractors.",
    } as unknown as JobRead;
    const { unmount } = render(<JobPreview job={english} />);
    // English reads as a left-aligned block: its lists line up and its periods end its lines.
    expect(screen.getByText(english.short_description!)).toHaveAttribute("dir", "ltr");
    expect(screen.getByText(/^Responsibilities:/)).toHaveAttribute("dir", "ltr");
    unmount();
    // A Hebrew text that opens with a Latin company name stays right to left (dir="auto" would flip it).
    const hebrew = {
      ...base,
      short_description: "Acme Facilities Co. מגייסת מנהל/ת אחזקה.",
      description: "Acme Facilities Co. מגייסת מנהל/ת אחזקה לקמפוס החדש.\nאחריות:\n- תכנון תחזוקה מונעת.",
    } as unknown as JobRead;
    render(<JobPreview job={hebrew} />);
    expect(screen.getByText(hebrew.short_description!)).toHaveAttribute("dir", "rtl");
    expect(screen.getByText(/לקמפוס החדש/)).toHaveAttribute("dir", "rtl");
  });
});
