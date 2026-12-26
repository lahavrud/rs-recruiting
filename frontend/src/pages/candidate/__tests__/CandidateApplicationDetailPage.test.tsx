/** The detail page shows the application's coarse state with its explanation. */
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import CandidateApplicationDetailPage from "@/pages/candidate/CandidateApplicationDetailPage";
import { getMyApplication, type CandidateApplicationDetail } from "@/services/candidate";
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
