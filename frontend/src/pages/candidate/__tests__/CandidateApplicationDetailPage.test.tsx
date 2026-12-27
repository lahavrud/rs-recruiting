/** The detail page shows the application's coarse state with its explanation. */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import CandidateApplicationDetailPage from "@/pages/candidate/CandidateApplicationDetailPage";
import {
  fetchApplicationResumeBlob,
  getMyApplication,
  type CandidateApplicationDetail,
} from "@/services/candidate";
import { CandidateApplicationState } from "@/types/enums";

vi.mock("@/services/candidate", () => ({
  getMyApplication: vi.fn(),
  fetchApplicationResumeBlob: vi.fn(),
  patchMyApplication: vi.fn(),
  withdrawApplication: vi.fn(),
}));

const t = (key: string) => i18n.t(key);

const DETAIL: CandidateApplicationDetail = {
  id: 7,
  submitted_at: "2026-12-01T10:00:00Z",
  state: CandidateApplicationState.RECEIVED,
  editable: true,
  withdrawable: true,
  job: { id: 11, title: "מנהל פעילות ניקיון", description: "תיאור", closed: false },
  my_answers: {
    service_concept: null,
    salary_expectations: null,
    strength: null,
    growth_area: null,
  },
  resume: null,
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/candidate/applications/7"]}>
      <Routes>
        <Route path="/candidate/applications/:id" element={<CandidateApplicationDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => vi.mocked(getMyApplication).mockReset());

describe("CandidateApplicationDetailPage state", () => {
  it.each(Object.values(CandidateApplicationState))(
    "%s: shows the label and its explanation",
    async (state) => {
      vi.mocked(getMyApplication).mockResolvedValueOnce({ ...DETAIL, state });
      renderPage();

      expect(
        await screen.findByText(t(`candidate:applications.state.${state}.label`)),
      ).toBeInTheDocument();
      expect(
        screen.getByText(t(`candidate:applications.state.${state}.note`)),
      ).toBeInTheDocument();
    },
  );

  it("hides the job-closed pill when the candidate was hired", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce({
      ...DETAIL,
      state: CandidateApplicationState.HIRED,
      job: { ...DETAIL.job, closed: true },
    });
    renderPage();

    expect(await screen.findByText(t("candidate:applications.state.hired.label"))).toBeInTheDocument();
    expect(screen.queryByText(t("candidate:applications.closedPill"))).not.toBeInTheDocument();
  });

  it("keeps the job-closed pill when the process ended", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce({
      ...DETAIL,
      state: CandidateApplicationState.CLOSED,
      job: { ...DETAIL.job, closed: true },
    });
    renderPage();

    expect(await screen.findByText(t("candidate:applications.closedPill"))).toBeInTheDocument();
  });
});

describe("CandidateApplicationDetailPage resume download", () => {
  const WITH_FILE = { ...DETAIL, resume: { filename: "cv.pdf", snapshot_present: true } };
  const httpError = (status: number) =>
    Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status } });

  beforeEach(() => vi.mocked(fetchApplicationResumeBlob).mockReset());

  async function clickDownload() {
    fireEvent.click(
      await screen.findByRole("button", { name: t("candidate:applications.detail.resumeDownload") }),
    );
  }

  it("says under the file that it is missing, and keeps the page, when the file is gone", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce(WITH_FILE);
    vi.mocked(fetchApplicationResumeBlob).mockRejectedValueOnce(httpError(404));
    renderPage();
    await clickDownload();

    expect(await screen.findByText(t("candidate:applications.detail.resumeMissing"))).toBeInTheDocument();
    // the page is still there: the job, the answers and the way to replace the file
    expect(screen.getByText(WITH_FILE.job.title, { selector: "h3" })).toBeInTheDocument();
    expect(screen.queryByText(t("candidate:applications.errors.generic"))).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: t("candidate:applications.detail.resumeMissingUpload") }),
    );
    expect(
      await screen.findByRole("button", { name: t("candidate:applications.edit.resumeReplace") }),
    ).toBeInTheDocument();
  });

  it("offers a mail to support for a missing file once the application is locked", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce({ ...WITH_FILE, editable: false });
    vi.mocked(fetchApplicationResumeBlob).mockRejectedValueOnce(httpError(404));
    renderPage();
    await clickDownload();

    expect(
      await screen.findByText(t("candidate:applications.detail.resumeMissingLocked"), { exact: false }),
    ).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "support@rs-recruiting.com" });
    expect(link.getAttribute("href")).toMatch(/^mailto:support@rs-recruiting\.com\?subject=/);
    expect(
      screen.queryByRole("button", { name: t("candidate:applications.detail.resumeMissingUpload") }),
    ).not.toBeInTheDocument();
  });

  it("keeps the page on any other failed download, and says so under the file", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce(WITH_FILE);
    vi.mocked(fetchApplicationResumeBlob).mockRejectedValueOnce(httpError(500));
    renderPage();
    await clickDownload();

    expect(await screen.findByRole("alert")).toHaveTextContent(t("candidate:applications.errors.generic"));
    expect(screen.getByText(WITH_FILE.job.title, { selector: "h3" })).toBeInTheDocument();
    expect(screen.queryByText(t("candidate:applications.detail.resumeMissing"))).not.toBeInTheDocument();
  });
});

describe("CandidateApplicationDetailPage title", () => {
  it("names the tab after the job, so several open applications are told apart", async () => {
    vi.mocked(getMyApplication).mockResolvedValueOnce(DETAIL);
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(document.title).toContain("מנהל פעילות ניקיון"));
    expect(document.title).toBe("הגשת מועמדות: מנהל פעילות ניקיון — RS Recruiting");
  });
});
