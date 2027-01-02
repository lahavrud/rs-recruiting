import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import type { AdminCompanyPage as Page } from "@/types/companies";

import AdminCompanyPage from "../AdminCompanyPage";

const mocks = vi.hoisted(() => ({
  getCompanyPage: vi.fn(),
  updateCompanyProfile: vi.fn(),
  approveCompany: vi.fn(),
  rejectCompany: vi.fn(),
  deleteCompany: vi.fn(),
  deleteOrphanCompany: vi.fn(),
  getJobApplicationCounts: vi.fn(),
  reloadPending: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/services/adminCompanies", () => ({
  getCompanyPage: mocks.getCompanyPage,
  updateCompanyProfile: mocks.updateCompanyProfile,
  approveCompany: mocks.approveCompany,
  rejectCompany: mocks.rejectCompany,
  deleteCompany: mocks.deleteCompany,
  deleteOrphanCompany: mocks.deleteOrphanCompany,
}));
vi.mock("@/services/adminJobs", () => ({
  getJobApplicationCounts: mocks.getJobApplicationCounts,
}));
vi.mock("@/hooks/usePendingCompanies", () => ({
  reloadPendingCompanies: mocks.reloadPending,
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => mocks.toast }));

const NAME = "מגן אבטחה";

function page(over: Partial<Page> = {}): Page {
  return {
    profile: {
      id: 4,
      user_id: 9,
      name: NAME,
      logo_url: null,
      company_id: "123456789",
      address: "הרצל 1, תל אביב",
      contact_email: "dana@magen.co.il",
      contact_first_name: "דנה",
      contact_last_name: "לוי",
      contact_mobile_phone: "0501234567",
      contact_landline_phone: null,
      created_at: "2026-03-14T08:00:00Z",
    },
    account: "active",
    jobs: [
      {
        id: 11,
        title: "מאבטח/ת לבניין משרדים",
        status: "PUBLISHED",
        published_at: "2026-12-01T08:00:00Z",
        created_at: "2026-11-30T08:00:00Z",
      },
      {
        id: 12,
        title: "קב״ט",
        status: "CLOSED",
        published_at: null,
        created_at: "2026-10-01T08:00:00Z",
      },
    ],
    delete_impact: { jobs: 2, applications: 7, users: 1 },
    ...over,
  } as Page;
}

function renderAt(id = "4") {
  return render(
    <MemoryRouter initialEntries={[`/admin/companies/${id}`]}>
      <Routes>
        <Route path="/admin/companies/:id" element={<AdminCompanyPage />} />
        <Route path="/admin/companies" element={<p>the companies list</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

function refused(status: number, data: unknown = {}): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("x", "ERR", { headers }, null, {
    status,
    data,
    statusText: "",
    headers,
    config: { headers },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  resetJobCountsCache();
  mocks.getCompanyPage.mockResolvedValue(page());
  mocks.getJobApplicationCounts.mockResolvedValue([
    {
      job_id: 11,
      title: "x",
      job_status: "PUBLISHED",
      company_name: NAME,
      counts: { PENDING_ADMIN_REVIEW: 3 },
      new_candidates: [],
      last_application_at: null,
      stale: false,
    },
  ]);
});

describe("the company page", () => {
  it("shows the company, its contact person and its jobs with their stages", async () => {
    renderAt();
    const h1 = await screen.findByRole("heading", { level: 1, name: NAME });
    // A Latin name keeps its punctuation at the right end ("Acme Co." read ".Acme Co" in RTL).
    expect(h1).toHaveAttribute("dir", "auto");
    expect(mocks.getCompanyPage).toHaveBeenCalledWith(4, expect.any(AbortSignal));
    // The contact person and each job's title are their own direction, on an inline span inside the line.
    expect(screen.getByText("דנה לוי")).toHaveAttribute("dir", "auto");
    const contact = screen.getByRole("group", { name: "יצירת קשר עם דנה לוי" });
    expect(
      within(contact)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([
      // No job in context: a short, formal greeting to the contact person, by first name.
      `https://wa.me/972501234567?text=${encodeURIComponent("שלום דנה, כאן RS Recruiting.")}`,
      "tel:0501234567",
      "mailto:dana@magen.co.il",
    ]);
    expect(screen.getByText(/חשבון פעיל/)).toBeInTheDocument();

    const jobs = screen.getByRole("region", { name: /משרות/ });
    const rows = within(jobs).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0]).getByRole("link", { name: "מאבטח/ת לבניין משרדים" }),
    ).toHaveAttribute("href", "/admin/jobs/11");
    const title = within(rows[0]).getByText("מאבטח/ת לבניין משרדים");
    expect(title).toHaveAttribute("dir", "auto");
    expect(title.closest("a")).not.toHaveAttribute("dir");
    expect(within(rows[0]).getByText(/^פורסמה ב-/)).toBeInTheDocument();
    expect(within(rows[1]).getByText("סגורה")).toBeInTheDocument();
    // Its candidates per stage, from the shared counts: three new ones link to that stage.
    expect(await within(rows[0]).findByRole("link", { name: /3/ })).toHaveAttribute(
      "href",
      expect.stringContaining("/admin/jobs/11"),
    );
  });

  it("says when an active company joined, on the account line, and only then", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page());
    const { unmount } = renderAt();
    expect(await screen.findByText(/חשבון פעיל/)).toHaveTextContent("חשבון פעיל · הצטרפה ב־14 במרץ 2026");
    unmount();

    for (const account of ["awaiting_approval", "link_expired", "invited", "no_account"] as const) {
      mocks.getCompanyPage.mockResolvedValueOnce(page({ account }));
      const view = renderAt();
      await screen.findByRole("heading", { level: 1, name: NAME });
      expect(screen.queryByText(/הצטרפה ב/)).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it("approves a company that waits, and reloads its account", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page({ account: "awaiting_approval" }));
    mocks.approveCompany.mockResolvedValue({});
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: "אישור החברה" }));
    await waitFor(() => expect(mocks.approveCompany).toHaveBeenCalledWith(9));
    expect(mocks.reloadPending).toHaveBeenCalled();
    expect(await screen.findByText(/חשבון פעיל/)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "אישור החברה" }),
    ).not.toBeInTheDocument();
  });

  it("offers a new link when the approval's expired", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page({ account: "link_expired" }));
    renderAt();
    expect(
      await screen.findByRole("button", { name: "שליחת קישור חדש" }),
    ).toBeInTheDocument();
  });

  it("rejects behind a confirmation, then goes back to the list", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page({ account: "awaiting_approval" }));
    mocks.rejectCompany.mockResolvedValue(undefined);
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: "דחייה" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "דחייה ומחיקה" }));
    await waitFor(() => expect(mocks.rejectCompany).toHaveBeenCalledWith(9));
    expect(await screen.findByText("the companies list")).toBeInTheDocument();
  });

  it("saves only the changed details, and refuses a bad phone under its field", async () => {
    mocks.updateCompanyProfile.mockImplementation((_id: number, body: object) =>
      Promise.resolve({ ...page().profile, ...body }),
    );
    renderAt();
    const save = await screen.findByRole("button", { name: "שמירת השינויים" });
    expect(save).toHaveAttribute("aria-disabled", "true");

    const mobile = screen.getByLabelText("טלפון נייד");
    fireEvent.change(mobile, { target: { value: "123" } });
    fireEvent.click(save);
    expect(
      await screen.findByText("יש להזין מספר נייד בן 10 ספרות, בלי מקפים, למשל 0501234567."),
    ).toBeInTheDocument();
    expect(mobile).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(document.activeElement).toBe(mobile));
    expect(mocks.updateCompanyProfile).not.toHaveBeenCalled();

    fireEvent.change(mobile, { target: { value: "0527654321" } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(mocks.updateCompanyProfile).toHaveBeenCalledWith(4, {
        contact_mobile_phone: "0527654321",
      }),
    );
    await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
  });

  it("puts a taken email under the email field", async () => {
    mocks.updateCompanyProfile.mockRejectedValue(refused(409));
    renderAt();
    const email = await screen.findByLabelText("דוא״ל לאיש קשר");
    fireEvent.change(email, { target: { value: "other@magen.co.il" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת השינויים" }));
    expect(
      await screen.findByText("הכתובת הזו כבר משמשת חשבון אחר."),
    ).toBeInTheDocument();
    // A screen reader hears the error with the field (Field links it), and focus lands there.
    expect(email).toHaveAccessibleDescription(/^הכתובת הזו כבר משמשת חשבון אחר\./);
    expect(email).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(email).toHaveFocus());
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("deletes only once the name is typed, says what goes with it, and leaves for the list", async () => {
    mocks.deleteCompany.mockResolvedValue(undefined);
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: "מחיקת החברה" }));
    const dialog = await screen.findByRole("dialog", { name: `מחיקת ${NAME}` });
    expect(within(dialog).getByText("שתי משרות")).toBeInTheDocument();
    expect(within(dialog).getByText("7 מועמדויות, עם ההערות שלהן")).toBeInTheDocument();
    expect(within(dialog).getByText("חשבון הכניסה של החברה")).toBeInTheDocument();
    expect(within(dialog).getByText(/המועמדים עצמם נשארים במערכת/)).toBeInTheDocument();

    const confirm = within(dialog).getByRole("button", { name: "מחיקה לצמיתות" });
    expect(confirm).toBeDisabled();
    const input = within(dialog).getByLabelText(/יש להקליד את שם החברה/);
    fireEvent.change(input, { target: { value: "מגן" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(input, { target: { value: ` ${NAME} ` } });
    fireEvent.click(confirm);
    await waitFor(() => expect(mocks.deleteCompany).toHaveBeenCalledWith(9));
    expect(mocks.deleteOrphanCompany).not.toHaveBeenCalled();
    expect(await screen.findByText("the companies list")).toBeInTheDocument();
  });

  it("deletes a company with no account through its profile", async () => {
    const orphan = page({
      account: "no_account",
      delete_impact: { jobs: 1, applications: 0, users: 0 },
    });
    mocks.getCompanyPage.mockResolvedValueOnce({
      ...orphan,
      profile: { ...orphan.profile, user_id: null },
    });
    mocks.deleteOrphanCompany.mockResolvedValue(undefined);
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: "מחיקת החברה" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("משרה אחת")).toBeInTheDocument();
    expect(within(dialog).queryByText("חשבון הכניסה של החברה")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/מועמדויות/)).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/יש להקליד/), {
      target: { value: NAME },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "מחיקה לצמיתות" }));
    await waitFor(() => expect(mocks.deleteOrphanCompany).toHaveBeenCalledWith(4));
  });

  it("says plainly when the company isn't there", async () => {
    mocks.getCompanyPage.mockRejectedValueOnce(refused(404));
    renderAt();
    expect(
      await screen.findByText("החברה לא נמצאה"),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לכל החברות" })).toHaveAttribute(
      "href",
      "/admin/companies",
    );
  });

  it("treats an id that isn't a number as missing, without a request", async () => {
    renderAt("abc");
    expect(
      await screen.findByText("החברה לא נמצאה"),
    ).toBeInTheDocument();
    expect(mocks.getCompanyPage).not.toHaveBeenCalled();
  });

  it("gives focus back to the delete button when the dialog closes", async () => {
    renderAt();
    const opener = await screen.findByRole("button", { name: "מחיקת החברה" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog");
    // Opens on the name field, as the Dialog's own first-field focus.
    await waitFor(() =>
      expect(document.activeElement).toBe(within(dialog).getByLabelText(/יש להקליד/)),
    );
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.activeElement).toBe(opener);
  });

  it("keeps focus on Save after a save turns the form clean, and on the field after a rename", async () => {
    mocks.updateCompanyProfile.mockImplementation((_id: number, body: object) =>
      Promise.resolve({ ...page().profile, ...body }),
    );
    renderAt();
    const save = await screen.findByRole("button", { name: "שמירת השינויים" });
    fireEvent.change(screen.getByLabelText("כתובת"), { target: { value: "ויצמן 2" } });
    save.focus();
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
    // Inactive, not disabled: the focused button keeps focus (a disabled one drops it to <body>).
    expect(document.activeElement).toBe(save);

    // A rename retitles the page; the h1 is the same element, so focus stays in the form.
    const name = screen.getByLabelText("שם החברה");
    name.focus();
    fireEvent.change(name, { target: { value: "מגן אבטחה בע״מ" } });
    fireEvent.submit(name.closest("form") as HTMLFormElement);
    await waitFor(() => expect(document.title).toContain("מגן אבטחה בע״מ"));
    expect(document.activeElement).toBe(name);
  });

  it("refuses a one-letter contact name before sending it", async () => {
    renderAt();
    const first = await screen.findByLabelText("שם פרטי");
    fireEvent.change(first, { target: { value: "א" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת השינויים" }));
    expect(await screen.findByText("יש להזין לפחות 2 תווים")).toBeInTheDocument();
    expect(first).toHaveAttribute("aria-invalid", "true");
    expect(mocks.updateCompanyProfile).not.toHaveBeenCalled();
    expect(screen.getByLabelText("כתובת")).toHaveAttribute("maxlength", "200");
  });

  it("puts any field a 422 names under it, in Hebrew, never the backend's text", async () => {
    mocks.updateCompanyProfile.mockRejectedValue(
      refused(422, {
        detail: [{ loc: ["body", "address"], msg: "String should have at most 200 characters" }],
      }),
    );
    renderAt();
    const address = await screen.findByLabelText("כתובת");
    fireEvent.change(address, { target: { value: "ויצמן 2" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת השינויים" }));
    expect(await screen.findByText("הערך אינו תקין.")).toBeInTheDocument();
    expect(screen.queryByText(/String should/)).not.toBeInTheDocument();
    expect(address).toHaveAttribute("aria-invalid", "true");
    await waitFor(() => expect(document.activeElement).toBe(address));
    expect(mocks.toast.error).not.toHaveBeenCalled();
  });

  it("focuses the account line after approving, and stays pending until the reload lands", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page({ account: "awaiting_approval" }));
    mocks.approveCompany.mockResolvedValue({});
    let land: (p: Page) => void = () => {};
    mocks.getCompanyPage.mockReturnValueOnce(new Promise<Page>((r) => (land = r)));
    renderAt();
    const approve = await screen.findByRole("button", { name: "אישור החברה" });
    approve.focus();
    fireEvent.click(approve);
    await waitFor(() => expect(mocks.approveCompany).toHaveBeenCalledTimes(1));
    // The approval is in but the page hasn't reloaded: a second press must not send again.
    await waitFor(() => expect(mocks.reloadPending).toHaveBeenCalled());
    fireEvent.click(approve);
    expect(approve).toHaveAttribute("aria-disabled", "true");
    expect(mocks.approveCompany).toHaveBeenCalledTimes(1);

    land(page({ account: "invited" }));
    const status = await screen.findByText("אושרה. ממתינה להפעלת החשבון");
    await waitFor(() => expect(document.activeElement).toBe(status));
    expect(screen.queryByRole("button", { name: "אישור החברה" })).not.toBeInTheDocument();
  });

  it("gives the not-found page its h1, focused", async () => {
    renderAt("abc");
    const h1 = await screen.findByRole("heading", {
      level: 1,
      name: "החברה לא נמצאה",
    });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it("gives the not-found page of a deleted company its h1, focused", async () => {
    mocks.getCompanyPage.mockRejectedValueOnce(refused(404));
    renderAt();
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("החברה לא נמצאה");
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it("focuses the heading of the load-error page", async () => {
    mocks.getCompanyPage.mockRejectedValueOnce(refused(500));
    renderAt();
    const h1 = await screen.findByRole("heading", { level: 1, name: "חברה" });
    await waitFor(() => expect(document.activeElement).toBe(h1));
  });

  it("keeps the buttons gone when the reload after an approval fails", async () => {
    mocks.getCompanyPage.mockResolvedValueOnce(page({ account: "awaiting_approval" }));
    mocks.approveCompany.mockResolvedValue({});
    mocks.getCompanyPage.mockRejectedValueOnce(refused(500));
    let retry: (p: Page) => void = () => {};
    mocks.getCompanyPage.mockReturnValueOnce(new Promise<Page>((r) => (retry = r)));
    renderAt();
    fireEvent.click(await screen.findByRole("button", { name: "אישור החברה" }));
    expect(await screen.findByText("אושרה. ממתינה להפעלת החשבון")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "אישור החברה" })).not.toBeInTheDocument();
    expect(mocks.approveCompany).toHaveBeenCalledTimes(1);
    retry(page({ account: "invited" }));
  });
});
