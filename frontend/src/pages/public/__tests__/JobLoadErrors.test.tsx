/**
 * Site audit B3: a failed or 404 job load rendered a bare box behind the
 * fixed header, so the page looked blank. The states must be visible, retry
 * an outage, and lead a closed or missing job back to the open jobs.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationPage from "@/pages/public/ApplicationPage";
import JobBoardPage from "@/pages/public/JobBoardPage";
import JobDetailPage from "@/pages/public/JobDetailPage";
import { getPublicJob, getPublicJobs } from "@/services/jobs";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(),
  getPublicJobs: vi.fn(),
  getJobCategories: vi.fn(async () => []),
  getJobCategory: vi.fn(),
  submitApplication: vi.fn(),
}));

class IntersectionObserverStub {
  observe() {}
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}
vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);

const t = (key: string) => i18n.t(key);

function httpError(status: number): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("failed", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: { detail: "x" },
  });
}

function renderAt(path: string) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/jobs" element={<JobBoardPage />} />
          <Route path="/jobs/:id" element={<JobDetailPage />} />
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
}

const retryButton = () => screen.getByRole("button", { name: t("common:retry") });

beforeEach(() => {
  vi.mocked(getPublicJob).mockReset();
  vi.mocked(getPublicJobs).mockReset();
});

describe("job board load failure", () => {
  it("shows the error under the hero with a retry that refetches", async () => {
    vi.mocked(getPublicJobs)
      .mockRejectedValueOnce(httpError(500))
      .mockResolvedValueOnce({ items: [], next_cursor: null });
    renderAt("/jobs");

    expect(await screen.findByRole("alert")).toHaveTextContent(t("publicJobs:board.errorLoad"));
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument(); // the hero stays
    // An outage must not read as "no open positions".
    expect(screen.queryByText(t("publicJobs:board.noPositions"))).not.toBeInTheDocument();

    fireEvent.click(retryButton());
    expect(await screen.findByText(t("publicJobs:board.noPositions"))).toBeInTheDocument();
    expect(getPublicJobs).toHaveBeenCalledTimes(2);
  });
});

describe.each([
  ["detail", "/jobs/11"],
  ["apply", "/jobs/11/apply"],
])("single job load failure on the %s page", (_page, path) => {
  it("offers a retry on an outage", async () => {
    vi.mocked(getPublicJob).mockRejectedValue(httpError(500));
    renderAt(path);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    fireEvent.click(retryButton());
    await waitFor(() => expect(getPublicJob).toHaveBeenCalledTimes(2));
  });

  it("sends a closed or missing job to the open jobs", async () => {
    vi.mocked(getPublicJob).mockRejectedValue(httpError(404));
    renderAt(path);

    expect(await screen.findByText(t("publicJobs:jobGone.title"))).toBeInTheDocument();
    expect(screen.getByRole("link", { name: t("publicJobs:jobGone.cta") })).toHaveAttribute(
      "href",
      "/jobs",
    );
    expect(screen.queryByRole("button", { name: t("common:retry") })).not.toBeInTheDocument();
  });
});
