import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import ApplicationRecordRoute from "@/pages/admin/ApplicationRecordRoute";
import { isUnresolvedRecordState } from "@/pages/admin/legacyRoutes";

const { mockGetApplication } = vi.hoisted(() => ({ mockGetApplication: vi.fn() }));

vi.mock("@/services/adminApplications", () => ({ getApplication: mockGetApplication }));

const NOT_FOUND = 404;
const APP_ID = 5;

function axiosError(status?: number) {
  return Object.assign(new Error("failed"), { isAxiosError: true, response: status ? { status } : undefined });
}

/** Where the router ended up, and the system Back. */
function Landed() {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="landed">{pathname + search}</output>
      <button type="button" onClick={() => navigate(-1)}>
        system-back
      </button>
    </>
  );
}

function renderAt(url: string, state?: unknown) {
  return render(
    <MemoryRouter initialEntries={["/admin", { pathname: url, state }]} initialIndex={1}>
      <Routes>
        <Route path="/admin/applications/:id" element={<ApplicationRecordRoute />} />
        <Route path="*" element={<Landed />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetApplication.mockResolvedValue({ id: 5, job_id: 7 });
});

describe("the old application record's address", () => {
  it("shows the job page's skeleton while it finds the job, then opens the candidate there", async () => {
    let answer: (v: unknown) => void = () => undefined;
    mockGetApplication.mockReturnValue(new Promise((r) => (answer = r)));
    renderAt("/admin/applications/5");
    expect(screen.getByRole("status", { name: "טוען…" })).toBeInTheDocument();
    expect(mockGetApplication).toHaveBeenCalledWith(APP_ID, expect.any(AbortSignal));
    answer({ id: 5, job_id: 7 });
    expect((await screen.findByTestId("landed")).textContent).toBe("/admin/jobs/7?candidate=5");
  });

  it("replaces the old address, so Back skips it", async () => {
    renderAt("/admin/applications/5");
    await screen.findByTestId("landed");
    fireEvent.click(screen.getByRole("button", { name: "system-back" }));
    await waitFor(() => expect(screen.getByTestId("landed").textContent).toBe("/admin"));
  });

  it("says not found inside the admin shell for an application that does not exist", async () => {
    mockGetApplication.mockRejectedValue(axiosError(NOT_FOUND));
    renderAt("/admin/applications/99");
    expect(await screen.findByRole("heading", { name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "חזרה למשרות" })).toHaveAttribute("href", "/admin");
  });

  it.each([
    ["not found", axiosError(NOT_FOUND)],
    ["a failed fetch", axiosError()],
  ])("marks the address as leading nowhere on %s, so the nav opens again", async (_label, err) => {
    mockGetApplication.mockRejectedValue(err);
    function StateProbe() {
      const { pathname, state } = useLocation();
      return <output data-testid="probe" data-path={pathname} data-unresolved={String(isUnresolvedRecordState(state))} />;
    }
    render(
      <MemoryRouter initialEntries={["/admin", "/admin/applications/99"]} initialIndex={1}>
        <StateProbe />
        <Routes>
          <Route path="/admin/applications/:id" element={<ApplicationRecordRoute />} />
        </Routes>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("probe")).toHaveAttribute("data-unresolved", "true"));
    expect(screen.getByTestId("probe")).toHaveAttribute("data-path", "/admin/applications/99");
  });

  it("says not found for an id that is no number, without asking the server", async () => {
    renderAt("/admin/applications/abc");
    expect(await screen.findByRole("heading", { name: "הדף לא נמצא" })).toBeInTheDocument();
    expect(mockGetApplication).not.toHaveBeenCalled();
  });

  it("offers a retry, not 'not found', when the fetch fails without an answer", async () => {
    mockGetApplication.mockRejectedValueOnce(axiosError());
    renderAt("/admin/applications/5");
    expect(await screen.findByText("לא הצלחנו לטעון את המועמדות.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "הדף לא נמצא" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect((await screen.findByTestId("landed")).textContent).toBe("/admin/jobs/7?candidate=5");
    expect(mockGetApplication).toHaveBeenCalledTimes(2);
  });

  it("titles the load error like any admin page: an h1, focused, with the document title", async () => {
    mockGetApplication.mockRejectedValue(axiosError());
    renderAt("/admin/applications/5");
    const h1 = await screen.findByRole("heading", { level: 1, name: "מועמדות" });
    await waitFor(() => expect(h1).toHaveFocus());
    expect(document.title).toBe("מועמדות — RS Recruiting");
    expect(screen.getByRole("alert")).toHaveTextContent("לא הצלחנו לטעון את המועמדות.");
  });
});
