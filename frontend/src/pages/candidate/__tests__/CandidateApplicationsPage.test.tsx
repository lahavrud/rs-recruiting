/**
 * Site audit B4: the applications page showed a bare red line with no way
 * to retry a failed load.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import CandidateApplicationsPage from "@/pages/candidate/CandidateApplicationsPage";
import { listMyApplications } from "@/services/candidate";

vi.mock("@/services/candidate", () => ({ listMyApplications: vi.fn() }));

const t = (key: string) => i18n.t(key);

const APP = {
  id: 7,
  submitted_at: new Date().toISOString(),
  state: "received" as const,
  editable: true,
  job: { id: 11, title: "מנהל פעילות ניקיון", closed: false },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <CandidateApplicationsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => vi.mocked(listMyApplications).mockReset());

describe("CandidateApplicationsPage load errors", () => {
  it("shows an error with a retry that reloads the list", async () => {
    vi.mocked(listMyApplications)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: [APP], next_cursor: null });
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("candidate:applications.errors.listLoadFailed"),
    );
    expect(screen.queryByText(t("candidate:applications.empty"))).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("common:retry") }));
    expect(await screen.findByText(APP.job.title)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps loaded rows and retries the next page when load-more fails", async () => {
    vi.mocked(listMyApplications)
      .mockResolvedValueOnce({ items: [APP], next_cursor: "c1" })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: [{ ...APP, id: 8, job: { ...APP.job, title: "רכז אחזקה" } }], next_cursor: null });
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: t("candidate:applications.loadMore") }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByText(APP.job.title)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("common:retry") }));
    expect(await screen.findByText("רכז אחזקה")).toBeInTheDocument();
    expect(vi.mocked(listMyApplications).mock.calls[2][0]).toBe("c1");
  });
});

describe("CandidateApplicationsPage state", () => {
  it("shows each application's coarse state", async () => {
    vi.mocked(listMyApplications).mockResolvedValueOnce({
      items: [
        { ...APP, id: 1, state: "in_process" },
        { ...APP, id: 2, state: "closed", job: { ...APP.job, closed: true } },
        { ...APP, id: 3, state: "hired" },
      ],
      next_cursor: null,
    });
    renderPage();

    expect(await screen.findByText("בתהליך")).toBeInTheDocument();
    expect(screen.getByText("הסתיימה")).toBeInTheDocument();
    expect(screen.getByText("נבחרת לתפקיד")).toBeInTheDocument();
    // The state replaces the old job-closed pill in the list.
    expect(screen.queryByText(t("candidate:applications.closedPill"))).not.toBeInTheDocument();
  });
});
