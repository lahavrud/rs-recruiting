import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import AdminJobPage from "@/pages/admin/job/AdminJobPage";

const { mockGetJob, mockCounts, mockApprove, mockReject, mockContact } = vi.hoisted(() => ({
  mockGetJob: vi.fn(),
  mockCounts: vi.fn(),
  mockApprove: vi.fn(),
  mockReject: vi.fn(),
  mockContact: vi.fn(),
}));

vi.mock("@/services/adminApplications", () => ({
  getApplications: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplication: vi.fn(),
  updateApplicationStatus: vi.fn(),
  getApplicationActivity: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
  getApplicationNotes: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "admin@example.com", role: "ADMIN" } }) }));
vi.mock("@/services/adminJobs", () => ({
  getJob: mockGetJob,
  getJobApplicationCounts: mockCounts,
  approveJob: mockApprove,
  rejectJob: mockReject,
  contactJob: mockContact,
  deleteJob: vi.fn(),
  updateJob: vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }) }));

const CONTACT = { name: "דנה כהן", email: "dana@example.test", phone: "0527654321" };
const PENDING = {
  id: 9,
  title: "רכזת גיוס",
  location: "חיפה",
  company_id: 1,
  status: "PENDING_APPROVAL",
  short_description: "גיוס לצוות קטן בצפון.",
  description: "ניהול תהליכי גיוס מקצה לקצה.",
  requirements: [{ text: "ניסיון של שנתיים בגיוס" }, { text: "עברית ואנגלית ברמה גבוהה" }],
  tags: ["משרה מלאה"],
  salary_min: 12000,
  salary_max: 15000,
  company_has_account: true,
  company_contact: CONTACT,
};
const HOLD_WAIT = { timeout: 3000 };

function axiosError(status: number, detail?: string) {
  return Object.assign(new Error("failed"), { isAxiosError: true, response: { status, data: { detail } } });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/admin/jobs/9"]}>
      <Routes>
        <Route path="/admin/jobs/:jobId" element={<AdminJobPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** A real press: the pointer goes down first, so the button's arming delay does not apply. */
function press(el: HTMLElement) {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
}

beforeEach(() => {
  vi.clearAllMocks();
  resetJobCountsCache();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  window.matchMedia = ((q: string) => ({
    matches: true,
    media: q,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  mockGetJob.mockResolvedValue(PENDING);
  mockCounts.mockResolvedValue([
    { job_id: 9, title: "רכזת גיוס", company_name: "חברה א", job_status: "PENDING_APPROVAL", counts: {}, new_candidates: [] },
  ]);
});

describe("PendingApproval on the job page", () => {
  it("shows no bar for a published job", async () => {
    mockGetJob.mockResolvedValue({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    await screen.findByText("רכזת גיוס", { selector: "span" });
    expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument();
  });

  it("shows the job as candidates will read it while it waits, and not once published", async () => {
    renderPage();
    const preview = await screen.findByRole("article", { name: "כך המשרה תופיע באתר" });
    for (const text of [
      PENDING.short_description,
      PENDING.description,
      ...PENDING.requirements.map((r) => r.text),
      "משרה מלאה",
      "חיפה",
    ]) {
      expect(preview).toHaveTextContent(text);
    }
    expect(preview).toHaveTextContent(/12,000.+15,000/);
    expect(within(preview).queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows no preview for a published job", async () => {
    mockGetJob.mockResolvedValue({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    await screen.findByText("רכזת גיוס", { selector: "span" });
    expect(screen.queryByRole("article", { name: "כך המשרה תופיע באתר" })).not.toBeInTheDocument();
  });

  it("approves: confirms on the button, then the bar leaves", async () => {
    mockApprove.mockResolvedValue({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledWith(PENDING.id));
    expect(await within(bar).findByRole("button", { name: /המשרה פורסמה/ })).toBeInTheDocument();
    await waitFor(() => expect(within(bar).queryByRole("button", { name: "דחייה" })).not.toBeInTheDocument());
    await waitFor(
      () => expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument(),
      HOLD_WAIT,
    );
    await waitFor(() =>
      expect(screen.queryByRole("article", { name: "כך המשרה תופיע באתר" })).not.toBeInTheDocument(),
    );
  });

  it("rejects only after confirming, then says so and leaves", async () => {
    mockReject.mockResolvedValue(undefined);
    // The reject reloads the job, which is closed by then.
    mockGetJob.mockResolvedValueOnce(PENDING).mockResolvedValue({ ...PENDING, status: "CLOSED", can_republish: false });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    fireEvent.click(within(bar).getByRole("button", { name: "דחייה" }));
    expect(mockReject).not.toHaveBeenCalled();
    const dialog = await screen.findByRole("dialog", { name: "דחיית המשרה" });
    expect(dialog).toHaveTextContent("תישלח אליה הודעה במייל");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחיית המשרה" }));
    await waitFor(() => expect(mockReject).toHaveBeenCalledWith(PENDING.id));
    expect(await within(bar).findByText("המשרה נדחתה")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByRole("region", { name: "המשרה ממתינה לאישור" })).not.toBeInTheDocument(),
      HOLD_WAIT,
    );
  });

  it("reloads the job after a reject, so the closed bar says when it closed", async () => {
    mockReject.mockResolvedValue(undefined);
    mockGetJob
      .mockResolvedValueOnce(PENDING)
      .mockResolvedValue({ ...PENDING, status: "CLOSED", closed_at: "2026-12-14T09:00:00Z", can_republish: false });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    fireEvent.click(within(bar).getByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog", { name: "דחיית המשרה" });
    fireEvent.click(within(dialog).getByRole("button", { name: "דחיית המשרה" }));
    const closed = await screen.findByRole("region", { name: "המשרה סגורה" }, HOLD_WAIT);
    await waitFor(() => expect(closed).toHaveTextContent("נסגרה ב־14 בדצמבר 2026."), HOLD_WAIT);
    expect(within(closed).queryByRole("button", { name: "פרסום מחדש" })).toBeNull();
  });

  it("says inline what failed, with a retry that approves again", async () => {
    mockApprove.mockRejectedValueOnce(axiosError(500)).mockResolvedValueOnce({ ...PENDING, status: "PUBLISHED" });
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    const alert = await within(bar).findByRole("alert");
    expect(alert).toHaveTextContent("השינוי לא נשמר. בדקו את החיבור.");
    // A failed approval offers reject again.
    expect(within(bar).getByRole("button", { name: "דחייה" })).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "נסו שוב" }));
    await waitFor(() => expect(mockApprove).toHaveBeenCalledTimes(2));
  });

  it("offers no retry when the job was already decided", async () => {
    mockApprove.mockRejectedValue(axiosError(400));
    renderPage();
    const bar = await screen.findByRole("region", { name: "המשרה ממתינה לאישור" });
    press(within(bar).getByRole("button", { name: "אישור ופרסום" }));
    const alert = await within(bar).findByRole("alert");
    expect(alert).toHaveTextContent("כבר הוחלט על המשרה הזו. רעננו את הדף.");
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("contacting the company from the job page", () => {
  it("links the company's name to its page", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: "חברה א" });
    expect(link).toHaveAttribute("href", "/admin/companies/1");
  });

  it("opens from the job header, sends the note, confirms, then closes", async () => {
    mockContact.mockResolvedValue(undefined);
    renderPage();
    await screen.findByText("חברה א");
    fireEvent.click(screen.getByRole("button", { name: "פנייה לחברה" }));
    const dialog = await screen.findByRole("dialog", { name: "פנייה לחברה" });
    expect(dialog).toHaveTextContent('מייל על המשרה "רכזת גיוס" יישלח אל חברה א.');
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "  אפשר לעדכן את השכר?  " } });
    press(within(dialog).getByRole("button", { name: "שליחת המייל" }));
    await waitFor(() => expect(mockContact).toHaveBeenCalledWith(PENDING.id, "אפשר לעדכן את השכר?"));
    expect(await within(dialog).findByRole("button", { name: /המייל נשלח/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "פנייה לחברה" })).not.toBeInTheDocument(), HOLD_WAIT);
  });

  it("keeps the note and says what failed when the send fails", async () => {
    mockContact.mockRejectedValue(axiosError(429));
    renderPage();
    await screen.findByText("חברה א");
    fireEvent.click(screen.getByRole("button", { name: "פנייה לחברה" }));
    const dialog = await screen.findByRole("dialog", { name: "פנייה לחברה" });
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "שאלה" } });
    press(within(dialog).getByRole("button", { name: "שליחת המייל" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("נשלחו יותר מדי פניות");
    expect(within(dialog).getByRole("textbox")).toHaveValue("שאלה");
    expect(within(dialog).getByRole("button", { name: "שליחת המייל" })).toBeInTheDocument();
  });

  it("offers the contact person, not a send, when the company has no account", async () => {
    mockGetJob.mockResolvedValue({ ...PENDING, company_has_account: false });
    renderPage();
    await screen.findByText("חברה א");
    expect(screen.queryByRole("button", { name: "פנייה לחברה" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "פרטי איש הקשר" }));
    const dialog = await screen.findByRole("dialog", { name: "פרטי איש הקשר" });
    expect(dialog).toHaveTextContent(
      "לחברה אין עדיין חשבון במערכת, ולכן אי אפשר לשלוח לה מייל מכאן. אפשר לפנות לאיש הקשר ישירות:",
    );
    expect(dialog).toHaveTextContent(CONTACT.name);
    expect(within(dialog).getByRole("link", { name: CONTACT.phone })).toHaveAttribute("href", `tel:${CONTACT.phone}`);
    expect(within(dialog).getByRole("link", { name: CONTACT.email })).toHaveAttribute("href", `mailto:${CONTACT.email}`);
    // The chat opens about this job, greeting the company's contact person by first name, formally.
    expect(within(dialog).getByRole("link", { name: `וואטסאפ: ${CONTACT.name}` })).toHaveAttribute(
      "href",
      `https://wa.me/972527654321?text=${encodeURIComponent("שלום דנה, כאן RS Recruiting בנוגע למשרת רכזת גיוס. יש לך כמה דקות לשיחה קצרה?")}`,
    );
    expect(within(dialog).queryByRole("button", { name: "שליחת המייל" })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox")).not.toBeInTheDocument();
    expect(mockContact).not.toHaveBeenCalled();
  });

  it("never says sent when the send is refused for a company with no account", async () => {
    mockContact.mockRejectedValue(axiosError(409, "company_has_no_account"));
    renderPage();
    await screen.findByText("חברה א");
    fireEvent.click(screen.getByRole("button", { name: "פנייה לחברה" }));
    const dialog = await screen.findByRole("dialog", { name: "פנייה לחברה" });
    press(within(dialog).getByRole("button", { name: "שליחת המייל" }));
    const told = await screen.findByRole("dialog", { name: "פרטי איש הקשר" });
    expect(within(told).getByRole("status")).toHaveTextContent("אי אפשר לשלוח לה מייל מכאן");
    expect(within(told).getByRole("link", { name: CONTACT.phone })).toBeInTheDocument();
    expect(screen.queryByText(/המייל נשלח/)).not.toBeInTheDocument();
  });
});
