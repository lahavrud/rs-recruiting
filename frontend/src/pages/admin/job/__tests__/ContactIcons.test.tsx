import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import ContactIcons from "@/pages/admin/job/components/ContactIcons";
import type { ApplicationWithDetails } from "@/types/candidates";

function app(suppressed: boolean): ApplicationWithDetails {
  return {
    id: 1,
    job_id: 7,
    candidate_id: 10,
    status: "PENDING_ADMIN_REVIEW",
    candidate_email_suppressed: suppressed,
    candidate: {
      id: 10,
      full_name: "דנה אחת",
      email: "dana@example.com",
      phone: "0501234567",
      linkedin_url: null,
    },
    job: { id: 7, title: "משרה" },
  } as unknown as ApplicationWithDetails;
}

const named = (key: string) => new RegExp(`^${i18n.t(`admin:jobPage.contact.${key}`)}:`);

describe("ContactIcons: an undeliverable email address (#1286)", () => {
  it("shows a deliverable address as the plain mail link", () => {
    render(<ContactIcons app={app(false)} />);
    expect(screen.getByRole("link", { name: named("email") })).toHaveAttribute("href", "mailto:dana@example.com");
    expect(screen.queryByRole("link", { name: named("emailSuppressed") })).toBeNull();
  });

  it("says a suppressed address is not valid, in the tip and the link's name, and keeps the address", () => {
    render(<ContactIcons app={app(true)} />);
    const link = screen.getByRole("link", { name: named("emailSuppressed") });
    expect(link).toHaveAttribute("href", "mailto:dana@example.com");
    expect(link).toHaveTextContent(i18n.t("admin:jobPage.contact.emailSuppressed"));
    expect(link.querySelector("svg")).toHaveClass("text-destructive");
    expect(screen.queryByRole("link", { name: named("email") })).toBeNull();
  });
});
