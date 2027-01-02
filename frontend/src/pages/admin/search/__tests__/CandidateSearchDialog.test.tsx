import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetListPlaces } from "@/hooks/useListPlace";
import CandidateSearchDialog from "@/pages/admin/search/CandidateSearchDialog";
import type { CandidateSearchHit } from "@/types/candidates";

const { mockSearch, mockDelete, toast } = vi.hoisted(() => ({
  mockSearch: vi.fn(),
  mockDelete: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/services/adminCandidates", () => ({
  searchCandidates: mockSearch,
  deleteCandidate: mockDelete,
  fetchResumeBlob: vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));
vi.mock("@/hooks/useListPlace", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useListPlace")>()),
  resetListPlaces: vi.fn(),
}));

const NOA: CandidateSearchHit = {
  id: 7,
  full_name: "נועה כהן",
  phone: "050-123-4567",
  email: "noa@example.test",
  linkedin_url: null,
  resume_path: "resumes/noa.pdf",
  applications: [
    { id: 31, job_id: 4, job_title: "טכנאית שירות", status: "PENDING_CONTACT" },
    { id: 12, job_id: 2, job_title: "מתקין", status: "REJECTED_BY_ADMIN" },
  ],
};

function Where() {
  const loc = useLocation();
  return <output data-testid="where">{loc.pathname + loc.search}</output>;
}

function renderDialog(onClose = vi.fn()) {
  render(
    <MemoryRouter initialEntries={["/admin"]}>
      <Routes>
        <Route path="*" element={<><CandidateSearchDialog onClose={onClose} /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  );
  return onClose;
}

async function search(text: string) {
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: text } });
}

function axiosError(status: number) {
  return Object.assign(new Error("failed"), { isAxiosError: true, response: { status } });
}

beforeEach(() => {
  mockSearch.mockReset().mockResolvedValue([NOA]);
  vi.mocked(resetListPlaces).mockClear();
  mockDelete.mockReset().mockResolvedValue(undefined);
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("CandidateSearchDialog", () => {
  it("opens with the field focused and searches what was typed", async () => {
    renderDialog();
    expect(screen.getByRole("searchbox")).toHaveFocus();

    await search("+972 50 123");

    expect(await screen.findByRole("button", { name: /נועה כהן/ })).toBeInTheDocument();
    expect(mockSearch).toHaveBeenCalledWith("+972 50 123", expect.any(AbortSignal));
  });

  it("is the admin's search field: named, capped at the API's length, and cleared back into focus", async () => {
    renderDialog();
    const box = screen.getByRole("searchbox", { name: "חיפוש מועמד" });
    expect(box).toHaveAttribute("maxlength", "100");
    // On a phone the dialog hangs from the top, so the field stays put as results come and go.
    expect(screen.getByRole("dialog")).toHaveClass("top-3", "sm:top-1/2");
    await search("נועה");
    fireEvent.click(screen.getByRole("button", { name: "ניקוי" }));
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
  });

  it("does not search a phone of under four digits, and says why", async () => {
    renderDialog();
    await search("05");

    expect(await screen.findByText(/לפחות 4 ספרות/)).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it("links each application to its job page, on the candidate and their stage, and closes", async () => {
    const onClose = renderDialog();
    await search("נועה");

    fireEvent.click(await screen.findByRole("link", { name: /טכנאית שירות/ }));

    expect(screen.getByTestId("where")).toHaveTextContent("/admin/jobs/4?stage=PENDING_CONTACT&candidate=31");
    expect(onClose).toHaveBeenCalled();
  });

  it("says so when nobody is found, and offers a retry when the search fails", async () => {
    mockSearch.mockResolvedValueOnce([]);
    renderDialog();
    await search("אין כזה");
    expect(await screen.findByText(/לא נמצאו מועמדים/)).toBeInTheDocument();

    mockSearch.mockRejectedValueOnce(new Error("down"));
    await search("אין כזו");
    fireEvent.click(await screen.findByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("button", { name: /נועה כהן/ })).toBeInTheDocument();
  });

  it("opens a person card with contact, CV and applications, and returns to the results", async () => {
    renderDialog();
    await search("נועה");
    fireEvent.click(await screen.findByRole("button", { name: /נועה כהן/ }));

    const card = screen.getByRole("article");
    expect(within(card).getByRole("heading", { name: "נועה כהן" })).toBeInTheDocument();
    // A person can have several applications here, so the chat opens with a plain greeting.
    expect(within(card).getByRole("link", { name: /וואטסאפ/ })).toHaveAttribute("href", `https://wa.me/972501234567?text=${encodeURIComponent("היי נועה, כאן RS Recruiting.")}`);
    expect(within(card).getAllByRole("link").slice(0, 3).map((a) => a.getAttribute("href")?.split(/[:/]/)[0])).toEqual(["https", "tel", "mailto"]);
    expect(within(card).getByRole("link", { name: /שיחת טלפון/ })).toHaveAttribute("href", "tel:0501234567");
    expect(within(card).getByRole("button", { name: /קורות חיים/ })).toBeInTheDocument();
    expect(within(card).getAllByRole("link", { name: /טכנאית שירות|מתקין/ })).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "חזרה לתוצאות" }));
    expect(screen.getByRole("searchbox")).toHaveValue("נועה");
  });

  it("deletes only after the full name is typed, then drops the person from the results", async () => {
    renderDialog();
    await search("נועה");
    fireEvent.click(await screen.findByRole("button", { name: /נועה כהן/ }));
    fireEvent.click(screen.getByRole("button", { name: "מחיקת הפרטים האישיים" }));

    const confirm = await screen.findByRole("dialog", { name: /מחיקת הפרטים של נועה כהן/ });
    const go = within(confirm).getByRole("button", { name: "מחיקה לצמיתות" });
    expect(go).toBeDisabled();
    fireEvent.change(within(confirm).getByRole("textbox"), { target: { value: "נועה" } });
    expect(go).toBeDisabled();
    fireEvent.change(within(confirm).getByRole("textbox"), { target: { value: " נועה  כהן " } });
    expect(go).toBeEnabled();

    fireEvent.click(go);

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith(7));
    expect(toast.success).toHaveBeenCalledWith("הפרטים האישיים נמחקו.");
    expect(await screen.findByText(/לא נמצאו מועמדים/)).toBeInTheDocument();
    // A kept candidates list (Back to it) would still show them with their details (#1344).
    expect(resetListPlaces).toHaveBeenCalled();
  });

  it("treats a person deleted meanwhile as deleted, and keeps the card on a failure", async () => {
    mockDelete.mockRejectedValueOnce(axiosError(409));
    renderDialog();
    await search("נועה");
    fireEvent.click(await screen.findByRole("button", { name: /נועה כהן/ }));
    fireEvent.click(screen.getByRole("button", { name: "מחיקת הפרטים האישיים" }));
    let confirm = await screen.findByRole("dialog", { name: /מחיקת הפרטים/ });
    fireEvent.change(within(confirm).getByRole("textbox"), { target: { value: "נועה כהן" } });
    fireEvent.click(within(confirm).getByRole("button", { name: "מחיקה לצמיתות" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הפרטים כבר נמחקו."));
    // Gone already: a kept list is just as stale.
    expect(resetListPlaces).toHaveBeenCalled();
    vi.mocked(resetListPlaces).mockClear();

    mockSearch.mockResolvedValueOnce([NOA]);
    await search("נועה כ");
    fireEvent.click(await screen.findByRole("button", { name: /נועה כהן/ }));
    mockDelete.mockRejectedValueOnce(axiosError(500));
    fireEvent.click(screen.getByRole("button", { name: "מחיקת הפרטים האישיים" }));
    confirm = await screen.findByRole("dialog", { name: /מחיקת הפרטים/ });
    fireEvent.change(within(confirm).getByRole("textbox"), { target: { value: "נועה כהן" } });
    fireEvent.click(within(confirm).getByRole("button", { name: "מחיקה לצמיתות" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("המחיקה נכשלה. אפשר לנסות שוב."));
    // Nothing was erased: the kept places stay.
    expect(resetListPlaces).not.toHaveBeenCalled();
    // The confirmation stays open to try again, over the same card.
    expect(within(confirm).getByRole("button", { name: "מחיקה לצמיתות" })).toBeEnabled();
    expect(screen.getByRole("article", { hidden: true })).toBeInTheDocument();
  });
});
