import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import axios from "axios";
import { MemoryRouter, Route, Routes, useLocation, useNavigationType } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetListPlaces } from "@/hooks/useListPlace";
import { resetApplicationNotesCache } from "@/pages/admin/job/useApplicationNotes";
import { getApplicationNotes, getApplications } from "@/services/adminApplications";
import { deleteCandidate, getCandidate, getCandidateActivity } from "@/services/adminCandidates";
import type { ApplicationWithDetails, CandidateAdminDetail } from "@/types/candidates";

import AdminPersonPage from "../AdminPersonPage";

vi.mock("@/services/adminCandidates", async (orig) => ({
  ...(await orig<typeof import("@/services/adminCandidates")>()),
  getCandidate: vi.fn(),
  getCandidateActivity: vi.fn(),
  deleteCandidate: vi.fn(),
  fetchResumeBlob: vi.fn(),
}));
vi.mock("@/services/adminApplications", () => ({
  getApplications: vi.fn(),
  getApplicationNotes: vi.fn().mockResolvedValue([
    { id: 1, application_id: 11, author_user_id: 1, author_email: "ד@rs.test", body: "דיברנו, מתאים למשרה", is_legacy: false, created_at: "2026-12-10T08:00:00Z", edited_at: null },
  ]),
  replaceApplicationResume: vi.fn(),
}));
vi.mock("@/hooks/useListPlace", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useListPlace")>()),
  resetListPlaces: vi.fn(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "a@rs.test", role: "ADMIN" } }) }));

const person = (over: Partial<CandidateAdminDetail> = {}) =>
  ({
    id: 5,
    full_name: "דנה לוי",
    email: "dana@test.com",
    phone: "050-1234567",
    resume_path: "resumes/dana.pdf",
    linkedin_url: null,
    created_at: "2026-11-01T08:00:00Z",
    last_activity: "2026-12-12T08:00:00Z",
    is_deleted: false,
    has_account: true,
    ...over,
  }) as CandidateAdminDetail;

const application = {
  id: 11,
  job_id: 7,
  candidate_id: 5,
  status: "INTERVIEWING",
  resume_path: null,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-12T08:00:00Z",
  job: { id: 7, title: "מנהל אחזקה", company_name: "אלפא" },
  candidate: {},
} as unknown as ApplicationWithDetails;

function Where() {
  const { pathname, search } = useLocation();
  return (
    <>
      <output data-testid="at">{pathname}</output>
      <output data-testid="search">{search}</output>
      <output data-testid="how">{useNavigationType()}</output>
    </>
  );
}

type Entry = string | { pathname: string; search?: string; state: unknown };

/** The page at `entry`; `before` are the history entries behind it (Back goes to the last). */
function renderPage(entry: Entry = "/admin/candidates/5", before: Entry[] = []) {
  return render(
    <MemoryRouter initialEntries={[...before, entry]} initialIndex={before.length}>
      <Routes>
        <Route path="/admin/candidates/:id" element={<AdminPersonPage />} />
        <Route path="/admin/candidates" element={<p>list</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getCandidate).mockResolvedValue(person());
  vi.mocked(getApplications).mockResolvedValue({ items: [application], next_cursor: null });
  vi.mocked(getCandidateActivity).mockResolvedValue({
    items: [
      { id: 1, action: "candidate.consent", actor_user_id: null, created_at: "2026-11-01T08:00:00Z", detail: null, ip_address: null, target_id: 5, target_type: "CandidateProfile", job_title: null },
    ],
    next_cursor: null,
  } as never);
});

describe("AdminPersonPage", () => {
  it("shows who they are, the CV, each application with its notes, and the history", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "דנה לוי" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /פתיחת קורות החיים/ })).toBeInTheDocument();
    const jobLink = screen.getByRole("link", { name: "מנהל אחזקה" });
    expect(jobLink).toHaveAttribute("href", expect.stringContaining("/admin/jobs/7"));
    expect(await screen.findByText("דיברנו, מתאים למשרה")).toBeInTheDocument();
    expect(await screen.findByText("ניתנה הסכמה לעיבוד הפרטים")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "וואטסאפ: דנה לוי" })).toBeInTheDocument();
  });

  it("opens WhatsApp with a plain greeting from the header, and about the job from each application", async () => {
    const second = { ...application, id: 12, job_id: 8, job: { id: 8, title: "טכנאי מיזוג", company_name: "בטא" } } as unknown as ApplicationWithDetails;
    vi.mocked(getApplications).mockResolvedValue({ items: [application, second], next_cursor: null });
    renderPage();
    const header = await screen.findByRole("group", { name: "יצירת קשר עם דנה לוי" });
    const text = (a: HTMLElement) => new URL(a.getAttribute("href") ?? "").searchParams.get("text");
    const links = within(header).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label")?.split(":")[0])).toEqual(["וואטסאפ", "שיחת טלפון", "מייל"]);
    expect(text(links[0])).toBe("היי דנה, כאן RS Recruiting.");
    // Repeated per application, each named by its job.
    expect(text(screen.getByRole("link", { name: "וואטסאפ בנוגע למשרה: מנהל אחזקה" }))).toBe(
      "היי דנה, כאן RS Recruiting בנוגע למועמדות שלך למשרת מנהל אחזקה. יש לך כמה דקות לשיחה קצרה?",
    );
    // Pulled out by the button's inset, so its glyph sits on the content edge.
    expect(screen.getByRole("link", { name: "וואטסאפ בנוגע למשרה: מנהל אחזקה" })).toHaveClass("-ms-2");
    expect(text(screen.getByRole("link", { name: "וואטסאפ בנוגע למשרה: טכנאי מיזוג" }))).toBe(
      "היי דנה, כאן RS Recruiting בנוגע למועמדות שלך למשרת טכנאי מיזוג. יש לך כמה דקות לשיחה קצרה?",
    );
  });

  it("offers no WhatsApp for an application when there is no phone", async () => {
    vi.mocked(getCandidate).mockResolvedValue(person({ phone: null }));
    renderPage();
    await screen.findByRole("link", { name: "מנהל אחזקה" });
    expect(screen.queryByRole("link", { name: /וואטסאפ/ })).toBeNull();
  });

  it("dates the last activity as the list does, not by a CV view in the history", async () => {
    vi.mocked(getCandidate).mockResolvedValue(person({ last_activity: "2026-12-12T08:00:00Z" }));
    vi.mocked(getCandidateActivity).mockResolvedValue({
      items: [
        { id: 2, action: "candidate.resume_view", actor_user_id: 1, created_at: "2027-01-02T08:00:00Z", detail: null, ip_address: null, target_id: 5, target_type: "CandidateProfile", job_title: null },
      ],
      next_cursor: null,
    } as never);
    renderPage();
    await screen.findByText("קורות החיים נצפו");
    expect(screen.getByText(/פעילות אחרונה ב־12 בדצמבר 2026/)).toBeInTheDocument();
    expect(screen.queryByText(/פעילות אחרונה ב־2 בינואר 2027/)).toBeNull();
  });

  it("keeps the loaded history when more fails, says so beside the button, and retries", async () => {
    const event = (id: number, action: string) => ({ id, action, actor_user_id: null, created_at: "2026-11-01T08:00:00Z", detail: null, ip_address: null, target_id: 5, target_type: "CandidateProfile", job_title: null });
    vi.mocked(getCandidateActivity)
      .mockResolvedValueOnce({ items: [event(1, "candidate.consent")], next_cursor: "c1" } as never)
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ items: [event(2, "candidate.terms_accept")], next_cursor: null } as never);
    renderPage();
    const more = await screen.findByRole("button", { name: "הצגת עוד" });
    fireEvent.click(more);
    expect(await screen.findByText("לא הצלחנו לטעון עוד פעולות.")).toBeInTheDocument();
    expect(screen.getByText("ניתנה הסכמה לעיבוד הפרטים")).toBeInTheDocument();
    expect(screen.queryByText("לא הצלחנו לטעון את ההיסטוריה.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "הצגת עוד" }));
    expect(await screen.findByText("אושרו תנאי השימוש")).toBeInTheDocument();
    expect(screen.getByText("ניתנה הסכמה לעיבוד הפרטים")).toBeInTheDocument();
    expect(screen.queryByText("לא הצלחנו לטעון עוד פעולות.")).toBeNull();
    expect(getCandidateActivity).toHaveBeenLastCalledWith(person().id, { limit: 50, cursor: "c1" }, undefined);
  });

  it("names note authors as the job page does, with the email isolated from the date", async () => {
    resetApplicationNotesCache();
    const note = (id: number, over: object) => ({ id, application_id: 11, author_user_id: null, author_email: null, body: `הערה ${id}`, is_legacy: false, created_at: "2026-12-02T08:00:00Z", edited_at: null, ...over });
    vi.mocked(getApplicationNotes).mockResolvedValueOnce([
      note(1, { author_user_id: 2, author_email: "dana@rs.test" }),
      note(2, { author_user_id: 1, author_email: "a@rs.test" }),
      note(3, { is_legacy: true }),
    ] as never);
    renderPage();
    const notes = await screen.findByRole("list", { name: "הערות" });
    const items = within(notes).getAllByRole("listitem");
    const other = within(items[0]).getByText("dana");
    expect(other.closest("bdi")).not.toBeNull();
    expect(within(items[1]).getByText("אני")).toBeInTheDocument();
    expect(within(items[2]).getByText("מהרשומה הקודמת")).toBeInTheDocument();
    expect(within(notes).queryByText("משתמש שנמחק")).toBeNull();
    expect(within(notes).queryByText("חשבון שנמחק")).toBeNull();
  });

  it("links back to the list with the search and filters it was opened from", async () => {
    renderPage({ pathname: "/admin/candidates/5", state: { listSearch: "?q=%D7%9B%D7%94%D7%9F&cv=1" } });
    const back = await screen.findByRole("link", { name: "חזרה למועמדים" });
    expect(back).toHaveAttribute("href", "/admin/candidates?q=%D7%9B%D7%94%D7%9F&cv=1");
  });

  it("links back to the plain list when opened from elsewhere, and never to another path", async () => {
    renderPage({ pathname: "/admin/candidates/5", state: { listSearch: "/evil" } });
    expect(await screen.findByRole("link", { name: "חזרה למועמדים" })).toHaveAttribute("href", "/admin/candidates");
  });

  it("opened from the list, goes Back to it (so the list is where it was), not to a new visit", async () => {
    renderPage({ pathname: "/admin/candidates/5", state: { listSearch: "?q=x" } }, ["/admin/candidates?q=x"]);
    fireEvent.click(await screen.findByRole("link", { name: "חזרה למועמדים" }));
    await waitFor(() => expect(screen.getByTestId("at")).toHaveTextContent(/^\/admin\/candidates$/));
    expect(screen.getByTestId("search")).toHaveTextContent("?q=x");
    expect(screen.getByTestId("how")).toHaveTextContent("POP");
  });

  it("opened from the list, a modified click (a new tab) leaves this page where it is", async () => {
    renderPage({ pathname: "/admin/candidates/5", state: { listSearch: "?q=x" } }, ["/admin/candidates?q=x"]);
    fireEvent.click(await screen.findByRole("link", { name: "חזרה למועמדים" }), { ctrlKey: true });
    expect(screen.getByTestId("at")).toHaveTextContent("/admin/candidates/5");
  });

  it("opened any other way, the link is a new visit to the plain list", async () => {
    renderPage("/admin/candidates/5", ["/admin/jobs/7"]);
    fireEvent.click(await screen.findByRole("link", { name: "חזרה למועמדים" }));
    await waitFor(() => expect(screen.getByTestId("at")).toHaveTextContent(/^\/admin\/candidates$/));
    expect(screen.getByTestId("how")).toHaveTextContent("PUSH");
  });

  it("names each application's CV controls by its job, so fifteen of them can be told apart", async () => {
    const second = { ...application, id: 12, job_id: 8, job: { id: 8, title: "טכנאי מיזוג", company_name: "בטא" } } as unknown as ApplicationWithDetails;
    vi.mocked(getApplications).mockResolvedValue({ items: [application, second], next_cursor: null });
    renderPage();
    expect(await screen.findByRole("button", { name: "קורות החיים שנשלחו: מנהל אחזקה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "קורות החיים שנשלחו: טכנאי מיזוג" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "החלפת קורות חיים: מנהל אחזקה" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "החלפת קורות חיים: טכנאי מיזוג" })).toBeInTheDocument();
  });

  it("says plainly when no one has that id", async () => {
    vi.mocked(getCandidate).mockRejectedValue(new axios.AxiosError("x", "404", undefined, undefined, { status: 404 } as never));
    renderPage();
    expect(await screen.findByRole("heading", { name: "המועמד לא נמצא" })).toBeInTheDocument();
  });

  it("offers a retry when the load fails", async () => {
    vi.mocked(getCandidate).mockRejectedValueOnce(new Error("boom"));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /ניסיון|נסו|שוב/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "דנה לוי" })).toBeInTheDocument();
  });

  it("shows the retry is under way, then the failure again if it fails again", async () => {
    let fail!: (e: Error) => void;
    vi.mocked(getCandidate)
      .mockRejectedValueOnce(new Error("boom"))
      .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /ניסיון|נסו|שוב/ }));
    expect(await screen.findByRole("status", { name: "פרטי המועמד נטענים…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /ניסיון|נסו|שוב/ })).toBeNull();
    fail(new Error("again"));
    expect(await screen.findByRole("button", { name: /ניסיון|נסו|שוב/ })).toBeInTheDocument();
  });

  it("deletes only after the full name is typed, then returns to the list", async () => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined as never);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "מחיקת הפרטים האישיים" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "מחיקה לצמיתות" });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "דנה לוי" } });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() => expect(deleteCandidate).toHaveBeenCalledWith(person().id));
    await waitFor(() => expect(screen.getByTestId("at")).toHaveTextContent("/admin/candidates"));
    expect(toast.success).toHaveBeenCalled();
    // A kept list (Back to it) would still show them as they were.
    expect(resetListPlaces).toHaveBeenCalled();
  });

  it("forgets kept list places when the person was erased meanwhile (409), not when the erase failed", async () => {
    const httpError = (status: number) => new axios.AxiosError("x", String(status), undefined, undefined, { status } as never);
    vi.mocked(deleteCandidate).mockRejectedValueOnce(httpError(500)).mockRejectedValueOnce(httpError(409));
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "מחיקת הפרטים האישיים" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "דנה לוי" } });
    const confirm = within(dialog).getByRole("button", { name: "מחיקה לצמיתות" });
    await waitFor(() => expect(confirm).toBeEnabled());
    fireEvent.click(confirm);
    await waitFor(() => expect(deleteCandidate).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(resetListPlaces).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(resetListPlaces).toHaveBeenCalled());
  });

  it("shows a deleted person without contact details or a delete action", async () => {
    vi.mocked(getCandidate).mockResolvedValue(person({ is_deleted: true, full_name: "[מחוק]", resume_path: null, email: "x@deleted" }));
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: /מייל/ })).toBeNull();
    // Not on the applications either: the phone is gone with the rest of the details.
    expect(screen.queryByRole("link", { name: /וואטסאפ/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "מחיקת הפרטים האישיים" })).toBeNull();
  });
});
