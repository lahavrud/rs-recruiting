/**
 * A guest whose CV was broken tried to apply again and met a dead end: the
 * server refuses a second application (409), and the editor it pointed to is
 * behind a login a guest does not have. The refusal must say how to update
 * the CV on the application already sent.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationPage from "@/pages/public/ApplicationPage";
import type { JobPublicRead } from "@/types/jobs";
import { clearAuthPrefillEmail, peekAuthPrefillEmail } from "@/utils/authPrefill";

const { mockSubmit, auth } = vi.hoisted(() => ({
  mockSubmit: vi.fn(),
  auth: { user: null as null | { role: string; email: string } },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/candidate", () => ({ getMe: vi.fn(async () => null) }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(async () => ({ id: 11, title: "מנהל פעילות", location: "ירושלים", my_application: null }) as JobPublicRead),
  submitApplication: mockSubmit,
}));

const t = (key: string) => i18n.t(key);

function conflict(detail: object) {
  return Object.assign(new Error("409"), { isAxiosError: true, response: { status: 409, data: { detail } } });
}

function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

async function applyAndSubmit(email = "Dana@example.com") {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/jobs/11/apply"]}>
        <Routes>
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
  fireEvent.change(await screen.findByLabelText(/שם מלא/), { target: { value: "דנה כהן" } });
  const emailInput = document.getElementById("email") as HTMLInputElement;
  if (!emailInput.readOnly) fireEvent.change(emailInput, { target: { value: email } });
  fireEvent.change(document.getElementById("phone")!, { target: { value: "0501234567" } });
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }));
  const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>("input[type=file]");
    if (!el) throw new Error("no file input yet");
    return el;
  });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }));
  await screen.findByRole("button", { name: t("publicJobs:application.submitText") });
  // The consents (a guest's step 3); a signed-in candidate has none left.
  for (const box of screen.queryAllByRole("checkbox")) fireEvent.click(box);
  const claim = screen.queryByRole("checkbox", { name: t("publicJobs:application.claim.toggle") });
  if (claim && (claim as HTMLInputElement).checked) fireEvent.click(claim);
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));
}

describe("a second application refused by the server (409)", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    auth.user = null;
    clearAuthPrefillEmail();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("offers a guest an account with the same address, or a mail to support", async () => {
    mockSubmit.mockRejectedValueOnce(conflict({ error_code: "already_applied_editable", application_id: 42 }));
    await applyAndSubmit();

    expect(await screen.findByText(/אפשר לפתוח חשבון עם אותה כתובת אימייל/)).toBeInTheDocument();
    // The address goes to the registration form in memory, never in the URL
    // (GA4's page_location carries the query string).
    const openAccount = screen.getByRole("link", { name: t("publicJobs:alreadyApplied.openAccount") });
    expect(openAccount).toHaveAttribute("href", "/register-candidate");
    const mail = screen.getByRole("link", { name: "support@rs-recruiting.com" });
    const params = new URLSearchParams((mail.getAttribute("href") ?? "").split("?")[1]);
    expect(params.get("subject")).toBe("עדכון קורות חיים: מנהל פעילות");
    expect(params.get("body")).toContain("Dana@example.com");
    // No link into the personal area: a guest has nothing to sign in with.
    expect(screen.queryByRole("link", { name: t("publicJobs:detail.editYourApplication") })).toBeNull();
    expect(document.getElementById("full_name")).toBeNull();
    fireEvent.click(openAccount);
    expect(peekAuthPrefillEmail()).toBe("Dana@example.com");
  });

  it("sends anyone with a locked application to support", async () => {
    mockSubmit.mockRejectedValueOnce(conflict({ error_code: "already_applied_locked" }));
    await applyAndSubmit();

    expect(await screen.findByText(/ההגשה כבר בטיפול/)).toBeInTheDocument();
    // The address stays whole and left to right inside the Hebrew sentence.
    const address = screen.getByText("support@rs-recruiting.com", { selector: "bdi" });
    expect(address).toHaveAttribute("dir", "ltr");
    expect(address).toHaveClass("whitespace-nowrap");
    expect(screen.getByRole("link", { name: t("publicJobs:alreadyApplied.mailCv") }).getAttribute("href")).toMatch(
      /^mailto:support@rs-recruiting\.com\?/,
    );
    expect(screen.queryByRole("link", { name: t("publicJobs:alreadyApplied.openAccount") })).toBeNull();
  });

  it("still takes a signed-in candidate with an editable application to its editor", async () => {
    auth.user = { role: "CANDIDATE", email: "dana@example.com" };
    mockSubmit.mockRejectedValueOnce(conflict({ error_code: "already_applied_editable", application_id: 42 }));
    await applyAndSubmit();

    expect(await screen.findByTestId("where")).toHaveTextContent("/candidate/applications/42");
  });
});
