import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import { resetListPlaces } from "@/hooks/useListPlace";
import { deleteCandidate, getCandidate, getCandidateRows } from "@/services/adminCandidates";
import { getJobApplicationCounts } from "@/services/adminJobs";
import type { CandidateAdminRead, CandidateListRow } from "@/types/candidates";

import CandidatesList from "../CandidatesList";
import { CANDIDATE_QUERY_MAX } from "../candidatesUtils";

vi.mock("@/services/adminCandidates", () => ({
  getCandidateRows: vi.fn(),
  getCandidate: vi.fn(),
  deleteCandidate: vi.fn(),
  searchCandidates: vi.fn(),
}));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));

function row(id: number, name: string, over: Partial<CandidateListRow> = {}): CandidateListRow {
  return {
    id,
    full_name: name,
    email: `p${id}@test.com`,
    phone: "050-1234567",
    has_cv: true,
    is_deleted: false,
    created_at: "2026-11-01T08:00:00Z",
    last_activity: "2026-12-20T08:00:00Z",
    applications: [
      { id: id * 10, job_id: 7, job_title: "מנהל אחזקה", status: "INTERVIEWING" },
      { id: id * 10 + 1, job_id: 8, job_title: "Finance Lead", status: "PENDING_ADMIN_REVIEW" },
    ],
    match: null,
    ...over,
  };
}

/** A person as the server returns them once erased (the tombstone scrub). */
function scrubbed(id: number): CandidateAdminRead {
  return {
    id,
    full_name: "[מחוק]",
    email: `deleted-${id}@deleted`,
    phone: null,
    resume_path: null,
    linkedin_url: null,
    consent_given_at: null,
    consent_policy_version: null,
    tos_accepted_at: null,
    tos_version: null,
    created_at: "2026-11-01T08:00:00Z",
    deleted_at: "2026-12-28T08:00:00Z",
    has_account: false,
    is_deleted: true,
    user_email: null,
    user_is_active: null,
  };
}

const page = (items: CandidateListRow[], next_cursor: string | null = null) => ({ items, next_cursor });

function Where() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderList(path = "/admin/candidates") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CandidatesList />
      <Where />
    </MemoryRouter>,
  );
}

const lastCall = () => vi.mocked(getCandidateRows).mock.lastCall?.[0];

let reachEnd: IntersectionObserverCallback | null = null;

/** The bottom of the list scrolls into view: the next page loads. */
async function scrollToEnd() {
  await act(async () => reachEnd?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
}

/** Erase Noa from her row menu, typing her name to confirm. */
async function eraseNoa() {
  fireEvent.keyDown(screen.getByRole("button", { name: "פעולות נוספות: נועה כהן" }), { key: "Enter" });
  const item = await screen.findByRole("menuitem", { name: "מחיקת הפרטים האישיים" });
  item.focus();
  fireEvent.keyDown(item, { key: "Enter" });
  const dialog = await screen.findByRole("dialog", { name: /מחיקת הפרטים/ });
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "נועה כהן" } });
  await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "מחיקה לצמיתות" })));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

/** The rows' own links (each row's name), in order. */
const rowLinks = () => screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/admin/candidates/"));

beforeEach(() => {
  reachEnd = null;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(cb: IntersectionObserverCallback) {
        reachEnd = cb;
      }
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  resetJobCountsCache();
  // Kept places are module state, like the real app's: each test starts with none.
  resetListPlaces();
  vi.mocked(getCandidateRows).mockResolvedValue(page([row(1, "נועה כהן"), row(2, "דן לוי", { has_cv: false, applications: [] })]));
  vi.mocked(getJobApplicationCounts).mockResolvedValue([
    { job_id: 7, title: "מנהל אחזקה", job_status: "PUBLISHED", company_id: 1, company_name: "א", counts: {}, new_candidates: [], last_application_at: null, stale: false },
    { job_id: 8, title: "Finance Lead", job_status: "PUBLISHED", company_id: 1, company_name: "א", counts: {}, new_candidates: [], last_application_at: null, stale: false },
  ]);
});
afterEach(() => vi.clearAllMocks());

describe("CandidatesList", () => {
  it("lists people with a link to their page, application chips, contact icons named per row, CV and activity", async () => {
    renderList();
    const noa = await screen.findByRole("link", { name: "נועה כהן" });
    expect(noa).toHaveAttribute("href", "/admin/candidates/1");
    expect(lastCall()).toMatchObject({ cursor: null, sort: "activity" });

    const chips = screen.getByRole("list", { name: "מועמדויות של נועה כהן" });
    const chip = within(chips).getByRole("link", { name: /מנהל אחזקה/ });
    expect(chip).toHaveAttribute("href", "/admin/jobs/7?stage=INTERVIEWING&candidate=10");
    expect(within(chips).getByRole("link", { name: /Finance Lead/ })).toBeInTheDocument();

    const contact = screen.getAllByRole("group", { name: /יצירת קשר עם נועה כהן/ })[0];
    expect(within(contact).getAllByRole("link").map((a) => a.getAttribute("aria-label"))).toEqual([
      "וואטסאפ: נועה כהן",
      "שיחת טלפון: נועה כהן",
      "מייל: נועה כהן",
    ]);
    // A list has no one job in context: the chat opens with a plain greeting.
    const wa = within(contact).getAllByRole("link")[0].getAttribute("href") ?? "";
    expect(new URL(wa).searchParams.get("text")).toBe("היי נועה, כאן RS Recruiting.");
    expect(screen.getByRole("button", { name: "פעולות נוספות: נועה כהן" })).toBeInTheDocument();
    expect(screen.getByText("ללא קורות חיים")).toBeInTheDocument();
    expect(screen.getByText("בלי מועמדות", { selector: "p" })).toBeInTheDocument();
    expect(screen.getAllByText(/פעילות אחרונה ב־/)).toHaveLength(2);
  });

  it("opens a person with the list's search in the navigation state, so their page links back to it", async () => {
    function Landed() {
      const { pathname, state } = useLocation();
      return <output data-testid="landed">{`${pathname} ${JSON.stringify(state)}`}</output>;
    }
    render(
      <MemoryRouter initialEntries={["/admin/candidates?q=%D7%9B%D7%94%D7%9F&cv=1"]}>
        <Routes>
          <Route path="/admin/candidates" element={<CandidatesList />} />
          <Route path="/admin/candidates/:id" element={<Landed />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole("link", { name: "נועה כהן" }));
    expect(await screen.findByTestId("landed")).toHaveTextContent('/admin/candidates/1 {"listSearch":"?q=%D7%9B%D7%94%D7%9F&cv=1"}');
  });

  it("shows why a row matched when the hit is in the CV, with the hit emphasised and nothing in the URL but the query", async () => {
    vi.mocked(getCandidateRows).mockResolvedValue(
      page([row(3, "דנה", { match: { field: "cv", snippet: "…שמונה שנים כמנהל אחזקה במגדלים…" } })]),
    );
    renderList("/admin/candidates?q=מנהל אחזקה");
    await screen.findByRole("link", { name: "דנה" });
    expect(lastCall()).toMatchObject({ q: "מנהל אחזקה" });
    expect(screen.getByText("בקורות החיים:")).toBeInTheDocument();
    const hit = screen.getByText("מנהל אחזקה", { selector: "mark" });
    expect(hit).toBeInTheDocument();
    expect(screen.getByTestId("search")).toHaveTextContent("?q=");
    expect(screen.getByTestId("search").textContent).not.toContain("שמונה");
  });

  it("labels a job-title match", async () => {
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(3, "דנה", { match: { field: "job", snippet: "מנהל אחזקה" } })]));
    renderList("/admin/candidates?q=אחזקה");
    await screen.findByRole("link", { name: "דנה" });
    expect(screen.getByText("במשרה:")).toBeInTheDocument();
  });

  it("reads filters and sort from the URL and sends them", async () => {
    renderList("/admin/candidates?stage=OFFER&job=7&cv=1&deleted=1&sort=name");
    await screen.findByRole("link", { name: "נועה כהן" });
    expect(lastCall()).toMatchObject({ stage: "OFFER", job_id: 7, has_cv: true, include_deleted: true, sort: "name" });
    expect(screen.getByRole("button", { name: /^מיון/ })).toHaveAccessibleName("מיון: שם (א-ת)");
    expect(screen.getByRole("button", { name: "יש קורות חיים" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "גם מחוקים" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^שלב/ })).toHaveAccessibleName("שלב: הצעה");
  });

  it("writes a filter to the URL and refetches from the first page", async () => {
    renderList();
    await screen.findByRole("link", { name: "נועה כהן" });
    fireEvent.click(screen.getByRole("button", { name: "יש קורות חיים" }));
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("?cv=1"));
    await waitFor(() => expect(lastCall()).toMatchObject({ cursor: null, has_cv: true }));
    // "No applications" drops a stage or job filter: nobody has both.
    fireEvent.click(screen.getByRole("button", { name: "בלי מועמדות" }));
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("?cv=1&noapp=1"));
  });

  it("types into the search, then puts the text in the URL once typing pauses", async () => {
    renderList();
    await screen.findByRole("link", { name: "נועה כהן" });
    fireEvent.change(screen.getByRole("searchbox", { name: "חיפוש ברשימת המועמדים" }), { target: { value: "אחזקה" } });
    expect(screen.getByTestId("search")).toBeEmptyDOMElement();
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("?q="), { timeout: 2000 });
    await waitFor(() => expect(lastCall()).toMatchObject({ q: "אחזקה" }));
  });

  it("opens the sort from the keyboard and writes it to the URL", async () => {
    renderList();
    await screen.findByRole("link", { name: "נועה כהן" });
    fireEvent.keyDown(screen.getByRole("button", { name: /^מיון/ }), { key: "Enter" });
    const item = await screen.findByRole("menuitemradio", { name: "שם (א-ת)" });
    item.focus();
    fireEvent.keyDown(item, { key: "Enter" });
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("?sort=name"));
  });

  it("says when there are no candidates at all", async () => {
    vi.mocked(getCandidateRows).mockResolvedValue(page([]));
    renderList();
    expect(await screen.findByText("עדיין אין מועמדים")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "ניקוי הסינון" })).toBeNull();
  });

  it("suggests clearing the filters when a narrowed list is empty, and clears them", async () => {
    vi.mocked(getCandidateRows).mockResolvedValue(page([]));
    renderList("/admin/candidates?q=zzz&cv=1");
    expect(await screen.findByText("לא נמצאו מועמדים", { selector: "h2" })).toBeInTheDocument();
    expect(screen.getByText(/לקצר את החיפוש או לנקות את הסינון/)).toBeInTheDocument();
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(1, "נועה כהן")]));
    const clearButtons = screen.getAllByRole("button", { name: "ניקוי הסינון" });
    fireEvent.click(clearButtons[clearButtons.length - 1]);
    await screen.findByRole("link", { name: "נועה כהן" });
    expect(screen.getByTestId("search")).toBeEmptyDOMElement();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("shows an error with a retry", async () => {
    vi.mocked(getCandidateRows).mockRejectedValueOnce(new Error("boom"));
    renderList();
    expect(await screen.findByText("לא הצלחנו לטעון את המועמדים.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "נסו שוב" }));
    expect(await screen.findByRole("link", { name: "נועה כהן" })).toBeInTheDocument();
  });

  it("marks a deleted person and offers no contact or delete for them", async () => {
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(5, "[מחוק]", { is_deleted: true, has_cv: false, phone: null })]));
    renderList("/admin/candidates?deleted=1");
    await screen.findByRole("link", { name: /\[מחוק\]/ });
    expect(screen.getByText("נמחק")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /יצירת קשר/ })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: /פעולות נוספות/ }), { key: "Enter" });
    expect(await screen.findByRole("menuitem", { name: "פתיחת העמוד המלא" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "מחיקת הפרטים האישיים" })).toBeNull();
  });

  it("deletes the personal data behind the typed name and drops the row", async () => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    renderList();
    await screen.findByRole("link", { name: "נועה כהן" });
    fireEvent.keyDown(screen.getByRole("button", { name: "פעולות נוספות: נועה כהן" }), { key: "Enter" });
    const item = await screen.findByRole("menuitem", { name: "מחיקת הפרטים האישיים" });
    item.focus();
    fireEvent.keyDown(item, { key: "Enter" });
    const dialog = await screen.findByRole("dialog", { name: /מחיקת הפרטים/ });
    const confirm = within(dialog).getByRole("button", { name: "מחיקה לצמיתות" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "נועה כהן" } });
    await act(async () => fireEvent.click(confirm));
    await waitFor(() => expect(deleteCandidate).toHaveBeenCalledWith(1));
    await waitFor(() => expect(screen.queryByRole("link", { name: "נועה כהן" })).toBeNull());
    expect(toast.success).toHaveBeenCalled();
  });

  it("with deleted people shown, keeps an erased person's row where it was, now marked deleted, and lists them once", async () => {
    // As on a real list sorted by name: the erased person is renamed "[מחוק]", which sorts onto a
    // later page, so the server's first page no longer has them. The row must stay anyway.
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    vi.mocked(getCandidate).mockResolvedValue(scrubbed(1));
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(3, "אביב אברהם"), row(1, "נועה כהן"), row(2, "דן לוי")], "c1"));
    renderList("/admin/candidates?deleted=1&sort=name");
    await screen.findByRole("link", { name: "נועה כהן" });
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(3, "אביב אברהם"), row(2, "דן לוי")], "c1"));
    await eraseNoa();
    // Give any refetch time to land, as the live check waited 1.5s.
    const settleMs = 50;
    await act(async () => new Promise((r) => setTimeout(r, settleMs)));
    const links = rowLinks();
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/admin/candidates/3", "/admin/candidates/1", "/admin/candidates/2"]);
    expect(links[1]).toHaveTextContent("[מחוק]");
    expect(screen.queryByText("נועה כהן")).toBeNull();
    expect(within(links[1].closest("li")!).queryByRole("group")).toBeNull();

    // Scrolling on reaches where "[מחוק]" now sorts: the server lists her again. One row, not two.
    const keyWarning = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getCandidateRows).mockResolvedValue(page([row(1, "[מחוק]", { is_deleted: true, has_cv: false, phone: null }), row(4, "רון שגיא")]));
    await scrollToEnd();
    await screen.findByRole("link", { name: "רון שגיא" });
    expect(lastCall()).toMatchObject({ cursor: "c1" });
    expect(rowLinks().map((a) => a.getAttribute("href"))).toEqual([
      "/admin/candidates/3",
      "/admin/candidates/1",
      "/admin/candidates/2",
      "/admin/candidates/4",
    ]);
    expect(keyWarning.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
    keyWarning.mockRestore();
  });

  it("with deleted people shown, drops the row when the erased person is gone by the read-back (404: purged)", async () => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    vi.mocked(getCandidate).mockRejectedValue({ response: { status: 404 } });
    renderList("/admin/candidates?deleted=1");
    await screen.findByRole("link", { name: "נועה כהן" });
    await eraseNoa();
    await waitFor(() => expect(screen.queryByRole("link", { name: "נועה כהן" })).toBeNull());
    expect(getCandidate).toHaveBeenCalledWith(1);
    expect(rowLinks().map((a) => a.getAttribute("href"))).toEqual(["/admin/candidates/2"]);
  });

  it.each([
    ["a server error", { response: { status: 500 } }],
    ["a network failure", new Error("Network Error")],
  ])("with deleted people shown, keeps the row scrubbed when the read-back fails with %s (the erase itself succeeded)", async (_, failure) => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    vi.mocked(getCandidate).mockRejectedValue(failure);
    vi.mocked(getCandidateRows).mockResolvedValue(
      page([row(1, "נועה כהן", { match: { field: "cv", snippet: "ניסיון בנועה" } }), row(2, "דן לוי")]),
    );
    renderList("/admin/candidates?deleted=1&q=%D7%A0%D7%95%D7%A2%D7%94");
    await screen.findByRole("link", { name: "נועה כהן" });
    await eraseNoa();
    const links = rowLinks();
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/admin/candidates/1", "/admin/candidates/2"]);
    expect(links[0]).toHaveTextContent("[מחוק]");
    expect(links[0]).toHaveTextContent("נמחק");
    const noa = links[0].closest("li")!;
    expect(within(noa).queryByRole("group")).toBeNull();
    expect(within(noa).queryByText("קורות חיים")).toBeNull();
    expect(within(noa).queryByText(/ניסיון/)).toBeNull();
    expect(screen.queryByText("נועה כהן")).toBeNull();
  });

  it("never sends a search longer than the API takes: the field stops at 100 and a long ?q= is cut", async () => {
    const long = "א".repeat(CANDIDATE_QUERY_MAX * 2);
    renderList(`/admin/candidates?q=${long}`);
    await screen.findByRole("link", { name: "נועה כהן" });
    expect(lastCall()?.q).toHaveLength(100);
    expect(screen.getByRole("searchbox")).toHaveAttribute("maxLength", "100");
    expect(screen.getByRole("searchbox")).toHaveValue("א".repeat(100));
  });

  it("explains a phone number that is too short to match", async () => {
    renderList();
    await screen.findByRole("link", { name: "נועה כהן" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "050" } });
    expect(screen.getByText(/לפחות 4 ספרות/)).toBeInTheDocument();
  });
});

/** A person page stand-in: the browser's Back, and a new visit to the list (a nav link). */
function PersonStub() {
  const navigate = useNavigate();
  return (
    <>
      <h1>person</h1>
      <button type="button" onClick={() => navigate(-1)}>
        back
      </button>
      <Link to="/admin/candidates">nav</Link>
    </>
  );
}

/** The list and a person page inside the shell's scroll pane, as in the app. */
function renderWithPerson(path = "/admin/candidates") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <main id="main-content">
        <Routes>
          <Route path="/admin/candidates" element={<CandidatesList />} />
          <Route path="/admin/candidates/:id" element={<PersonStub />} />
        </Routes>
      </main>
    </MemoryRouter>,
  );
}

const pane = () => document.getElementById("main-content")!;
/** Where the pane was when Yael's page was opened. */
const LEFT_AT = 640;

/** Two pages loaded (Noa, Dan; then Yael), scrolled down, then Yael's page opened. */
async function leaveFromPageTwo(path?: string) {
  vi.mocked(getCandidateRows)
    .mockResolvedValueOnce(page([row(1, "נועה כהן"), row(2, "דן לוי")], "c2"))
    .mockResolvedValueOnce(page([row(3, "יעל שמש")]));
  renderWithPerson(path);
  await screen.findByRole("link", { name: "נועה כהן" });
  await scrollToEnd();
  await screen.findByRole("link", { name: "יעל שמש" });
  pane().scrollTop = LEFT_AT;
  fireEvent.click(screen.getByRole("link", { name: "יעל שמש" }));
  await screen.findByRole("heading", { name: "person" });
  pane().scrollTop = 0;
  vi.mocked(getCandidateRows).mockClear();
}

describe("CandidatesList: Back returns to the same place (#1344)", () => {
  it("shows the rows it had at the offset it had, with no request", async () => {
    await leaveFromPageTwo();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "יעל שמש" });
    expect(rowLinks().map((a) => a.textContent)).toEqual(["נועה כהן", "דן לוי", "יעל שמש"]);
    expect(pane().scrollTop).toBe(LEFT_AT);
    expect(getCandidateRows).not.toHaveBeenCalled();
  });

  it("pages on from where the restored rows end", async () => {
    vi.mocked(getCandidateRows)
      .mockResolvedValueOnce(page([row(1, "נועה כהן")], "c2"))
      .mockResolvedValueOnce(page([row(2, "דן לוי")], "c3"));
    renderWithPerson();
    await screen.findByRole("link", { name: "נועה כהן" });
    await scrollToEnd();
    fireEvent.click(await screen.findByRole("link", { name: "דן לוי" }));
    await screen.findByRole("heading", { name: "person" });
    vi.mocked(getCandidateRows).mockClear().mockResolvedValueOnce(page([row(3, "יעל שמש")]));
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "דן לוי" });
    expect(getCandidateRows).not.toHaveBeenCalled();
    await scrollToEnd();
    await screen.findByRole("link", { name: "יעל שמש" });
    expect(lastCall()?.cursor).toBe("c3");
  });

  it("keeps the search and filters of the entry it returns to", async () => {
    await leaveFromPageTwo("/admin/candidates?q=%D7%9B%D7%94%D7%9F&cv=1");
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "יעל שמש" });
    expect(screen.getByRole("searchbox")).toHaveValue("כהן");
    expect(getCandidateRows).not.toHaveBeenCalled();
  });

  it("starts at the top with page 1 on a new visit (a nav link), not a Back", async () => {
    await leaveFromPageTwo();
    vi.mocked(getCandidateRows).mockResolvedValueOnce(page([row(1, "נועה כהן"), row(2, "דן לוי")], "c2"));
    fireEvent.click(screen.getByRole("link", { name: "nav" }));
    await screen.findByRole("link", { name: "דן לוי" });
    expect(screen.queryByRole("link", { name: "יעל שמש" })).toBeNull();
    expect(pane().scrollTop).toBe(0);
    expect(getCandidateRows).toHaveBeenCalledTimes(1);
    expect(lastCall()?.cursor).toBeNull();
  });

  it("starts over once the kept places are forgotten (an erase on the person page, a logout)", async () => {
    await leaveFromPageTwo();
    resetListPlaces();
    vi.mocked(getCandidateRows).mockResolvedValueOnce(page([row(1, "נועה כהן")], "c2"));
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "נועה כהן" });
    expect(screen.queryByRole("link", { name: "יעל שמש" })).toBeNull();
    expect(getCandidateRows).toHaveBeenCalledTimes(1);
  });

  it("after its own row menu's erase, keeps its place without the erased person", async () => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    vi.mocked(getCandidateRows)
      .mockResolvedValueOnce(page([row(1, "נועה כהן"), row(2, "דן לוי")], "c2"))
      .mockResolvedValueOnce(page([row(3, "יעל שמש")]));
    renderWithPerson();
    await screen.findByRole("link", { name: "נועה כהן" });
    await scrollToEnd();
    await screen.findByRole("link", { name: "יעל שמש" });
    await eraseNoa();
    await waitFor(() => expect(screen.queryByRole("link", { name: "נועה כהן" })).toBeNull());
    pane().scrollTop = LEFT_AT;
    fireEvent.click(screen.getByRole("link", { name: "יעל שמש" }));
    await screen.findByRole("heading", { name: "person" });
    pane().scrollTop = 0;
    vi.mocked(getCandidateRows).mockClear();
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "יעל שמש" });
    expect(rowLinks().map((a) => a.textContent)).toEqual(["דן לוי", "יעל שמש"]);
    expect(pane().scrollTop).toBe(LEFT_AT);
    expect(getCandidateRows).not.toHaveBeenCalled();
  });

  it("keeps no place when the kept places were reset while it was on screen (an erase from the search dialog over it)", async () => {
    vi.mocked(getCandidateRows)
      .mockResolvedValueOnce(page([row(1, "נועה כהן"), row(2, "דן לוי")], "c2"))
      .mockResolvedValueOnce(page([row(3, "יעל שמש")]));
    renderWithPerson();
    await screen.findByRole("link", { name: "נועה כהן" });
    await scrollToEnd();
    await screen.findByRole("link", { name: "יעל שמש" });
    // The dialog's erase resets the places; the list under it still shows the row as it was.
    act(() => resetListPlaces());
    pane().scrollTop = LEFT_AT;
    fireEvent.click(screen.getByRole("link", { name: "יעל שמש" }));
    await screen.findByRole("heading", { name: "person" });
    pane().scrollTop = 0;
    vi.mocked(getCandidateRows).mockClear().mockResolvedValueOnce(page([row(2, "דן לוי")], "c2"));
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "דן לוי" });
    expect(screen.queryByRole("link", { name: "נועה כהן" })).toBeNull();
    expect(getCandidateRows).toHaveBeenCalledTimes(1);
    expect(lastCall()?.cursor).toBeNull();
  });

  it("keeps no place after a dialog erase over it and then its own row menu's erase", async () => {
    vi.mocked(deleteCandidate).mockResolvedValue(undefined);
    vi.mocked(getCandidateRows)
      .mockResolvedValueOnce(page([row(1, "נועה כהן"), row(2, "דן לוי")], "c2"))
      .mockResolvedValueOnce(page([row(3, "יעל שמש")]));
    renderWithPerson();
    await screen.findByRole("link", { name: "נועה כהן" });
    await scrollToEnd();
    await screen.findByRole("link", { name: "יעל שמש" });
    // The dialog erased דן לוי: his row stays on screen. Erasing נועה from the list's own row
    // menu doesn't make that row current.
    act(() => resetListPlaces());
    await eraseNoa();
    await waitFor(() => expect(screen.queryByRole("link", { name: "נועה כהן" })).toBeNull());
    pane().scrollTop = LEFT_AT;
    fireEvent.click(screen.getByRole("link", { name: "יעל שמש" }));
    await screen.findByRole("heading", { name: "person" });
    pane().scrollTop = 0;
    vi.mocked(getCandidateRows).mockClear().mockResolvedValueOnce(page([row(3, "יעל שמש")]));
    fireEvent.click(screen.getByRole("button", { name: "back" }));
    await screen.findByRole("link", { name: "יעל שמש" });
    expect(screen.queryByRole("link", { name: "דן לוי" })).toBeNull();
    expect(getCandidateRows).toHaveBeenCalledTimes(1);
    expect(lastCall()?.cursor).toBeNull();
  });
});
