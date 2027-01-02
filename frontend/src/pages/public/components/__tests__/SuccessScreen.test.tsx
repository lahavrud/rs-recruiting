/**
 * Candidates came back to apply again with a better CV and were refused as a
 * duplicate (apply-refusals review, 2026-12-28). The success screen now says
 * there's no need to send again, and how to update the CV.
 */
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import i18n from "@/i18n";
import type { JobPublicRead } from "@/types/jobs";

import SuccessScreen from "../SuccessScreen";

const job = { id: 11, title: "מנהל פעילות" } as JobPublicRead;

function renderScreen(isSignedIn: boolean) {
  render(
    <MemoryRouter>
      <SuccessScreen
        job={job}
        isClaimingAccount={false}
        isSignedIn={isSignedIn}
        email="dana@example.com"
      />
    </MemoryRouter>,
  );
}

describe("SuccessScreen: no need to send again", () => {
  it("tells a guest to mail an updated CV to support, titled with the job", () => {
    renderScreen(false);

    expect(screen.getByText(/אין צורך להגיש שוב/)).toBeInTheDocument();
    const mail = screen.getByRole("link", { name: "support@rs-recruiting.com" });
    expect(mail).toHaveAttribute("dir", "ltr");
    const params = new URLSearchParams((mail.getAttribute("href") ?? "").split("?")[1]);
    expect(params.get("subject")).toBe("עדכון קורות חיים: מנהל פעילות");
    expect(params.get("body")).toContain("dana@example.com");
  });

  it("sends a signed-in candidate to their applications instead", () => {
    renderScreen(true);

    expect(screen.getByText(/אין צורך להגיש שוב/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: i18n.t("nav:myApplications") }),
    ).toHaveAttribute("href", "/candidate/applications");
    expect(
      screen.queryByRole("link", { name: "support@rs-recruiting.com" }),
    ).toBeNull();
  });
});
