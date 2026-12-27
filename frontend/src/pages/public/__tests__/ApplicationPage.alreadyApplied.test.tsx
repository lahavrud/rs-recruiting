/**
 * Site audit B11: a candidate who already applied got a blank apply form at
 * /jobs/:id/apply (the job page already knew and said "עריכת ההגשה שלי").
 * The apply page must say so and link to the existing application instead.
 */
import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationPage from "@/pages/public/ApplicationPage";
import type { JobPublicRead } from "@/types/jobs";

const { mockGetJob, mockTrack } = vi.hoisted(() => ({ mockGetJob: vi.fn(), mockTrack: vi.fn() }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: "CANDIDATE", email: "dana@example.com" } }),
}));
vi.mock("@/utils/analytics", () => ({ trackEvent: mockTrack }));
vi.mock("@/services/candidate", () => ({ getMe: vi.fn(async () => null) }));
vi.mock("@/services/jobs", () => ({ getPublicJob: mockGetJob, submitApplication: vi.fn() }));

const t = (key: string) => i18n.t(key);

function job(myApplication: JobPublicRead["my_application"]): JobPublicRead {
  return { id: 7, title: "מנהל אחזקה", location: "חיפה", my_application: myApplication } as JobPublicRead;
}

function renderPage() {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/jobs/7/apply"]}>
        <Routes>
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

describe("ApplicationPage for a job the candidate already applied to", () => {
  beforeEach(() => {
    mockGetJob.mockReset();
    mockTrack.mockReset();
  });

  it("shows the already-applied state with a link to edit the application", async () => {
    mockGetJob.mockResolvedValue(job({ id: 42, editable: true }));
    renderPage();

    expect(await screen.findByText(t("publicJobs:alreadyApplied.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("publicJobs:detail.editYourApplication") })).toHaveAttribute(
      "href",
      "/candidate/applications/42",
    );
    expect(screen.getByRole("link", { name: t("publicJobs:application.backToJob") })).toHaveAttribute(
      "href",
      "/jobs/7",
    );
    expect(document.getElementById("full_name")).toBeNull();
    expect(mockTrack).not.toHaveBeenCalledWith("apply_start", expect.anything());
  });

  it("sends a locked application's new CV to support, and still links to the application", async () => {
    mockGetJob.mockResolvedValue(job({ id: 43, editable: false }));
    renderPage();

    expect(await screen.findByText(/ההגשה כבר בטיפול/)).toHaveTextContent("support@rs-recruiting.com");
    const mail = screen.getByRole("link", { name: t("publicJobs:alreadyApplied.mailCv") });
    const href = mail.getAttribute("href") ?? "";
    expect(href.startsWith("mailto:support@rs-recruiting.com?")).toBe(true);
    const params = new URLSearchParams(href.split("?")[1]);
    expect(params.get("subject")).toBe("עדכון קורות חיים: מנהל אחזקה");
    expect(params.get("body")).toContain("dana@example.com");
    expect(screen.getByRole("link", { name: t("publicJobs:alreadyApplied.viewApplication") })).toHaveAttribute(
      "href",
      "/candidate/applications/43",
    );
    expect(screen.queryByRole("link", { name: t("publicJobs:detail.editYourApplication") })).toBeNull();
  });

  it("still shows the form when there is no application for this job", async () => {
    mockGetJob.mockResolvedValue(job(null));
    renderPage();

    expect(await screen.findByLabelText(/שם מלא/)).toBeInTheDocument();
    expect(screen.queryByText(t("publicJobs:alreadyApplied.title"))).toBeNull();
  });
});
