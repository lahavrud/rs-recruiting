/**
 * Site audit B4: a failed applications load rendered as "0 applications /
 * you haven't applied yet", so a candidate on a bad connection concluded the
 * application was lost. It must read as an error, with a retry.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import CandidateDashboard from "@/components/dashboard/CandidateDashboard";
import i18n from "@/i18n";
import { getMe, listMyApplications, type CandidateMeRead } from "@/services/candidate";

vi.mock("@/services/candidate", () => ({
  getMe: vi.fn(),
  listMyApplications: vi.fn(),
}));

const t = (key: string) => i18n.t(key);

const ME = {
  id: 1,
  email: "dana@example.com",
  full_name: "דנה כהן",
  phone: null,
  linkedin_url: null,
  resume_path: null,
  resume_filename: null,
  consent_given_at: null,
  consent_policy_version: null,
  created_at: "2026-01-01T00:00:00Z",
} as CandidateMeRead;

const APP = {
  id: 7,
  submitted_at: new Date().toISOString(),
  state: "received" as const,
  editable: true,
  job: { id: 11, title: "מנהל פעילות ניקיון", closed: false },
};

function renderDashboard() {
  return render(
    <MemoryRouter>
      <CandidateDashboard />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.mocked(getMe).mockReset().mockResolvedValue(ME);
  vi.mocked(listMyApplications).mockReset();
});

describe("CandidateDashboard applications load", () => {
  it("shows an error with a retry, not the empty state, when the load fails", async () => {
    vi.mocked(listMyApplications).mockRejectedValueOnce(new Error("offline"));
    renderDashboard();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("candidate:applications.errors.listLoadFailed"),
    );
    expect(screen.queryByText(t("dashboard:candidate.recentApplications.empty"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("dashboard:candidate.stats.applicationsHintEmpty"))).not.toBeInTheDocument();
    expect(screen.queryByText(t("dashboard:candidate.browseCta.titleFirst"))).not.toBeInTheDocument();
  });

  it("retry loads the applications", async () => {
    vi.mocked(listMyApplications)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: [APP], next_cursor: null });
    renderDashboard();

    fireEvent.click(await screen.findByRole("button", { name: t("common:retry") }));
    expect(await screen.findByText(APP.job.title)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(listMyApplications).toHaveBeenCalledTimes(2);
  });

  it("still shows the empty state when there really are no applications", async () => {
    vi.mocked(listMyApplications).mockResolvedValueOnce({ items: [], next_cursor: null });
    renderDashboard();

    expect(await screen.findByText(t("dashboard:candidate.recentApplications.empty"))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
