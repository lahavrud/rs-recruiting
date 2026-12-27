import { act, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { reloadPendingCompanies, resetPendingCompaniesCache } from "@/hooks/usePendingCompanies";
import AdminCompaniesPage from "@/pages/admin/AdminCompaniesPage";
import type { PendingCompanyRead } from "@/types/companies";

const { svc } = vi.hoisted(() => ({
  svc: {
    getPendingCompanyCount: vi.fn(),
    getPendingCompanies: vi.fn(),
    approveCompany: vi.fn(),
    rejectCompany: vi.fn(),
    getActiveCompanies: vi.fn(),
    getCompanyProfile: vi.fn(),
    deleteCompany: vi.fn(),
    deleteOrphanCompany: vi.fn(),
  },
}));
vi.mock("@/services/adminCompanies", () => svc);
vi.mock("@/services/adminInvites", () => ({ getInvites: vi.fn().mockResolvedValue({ items: [], next_cursor: null }) }));
vi.mock("@/services/adminJobs", () => ({
  getJobApplicationCounts: vi.fn().mockResolvedValue([]),
  getJobs: vi.fn().mockResolvedValue({ items: [], next_cursor: null }),
}));
// The overview still counts every company not yet active: the list must not read it.
vi.mock("@/hooks/useAdminOverview", () => ({
  useAdminOverview: () => ({
    data: { inbox: { pending_companies: 4, pending_invites: 0 }, stats: { active_companies: 5 } },
    loading: false,
    error: null,
    reload: () => undefined,
  }),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

function row(id: number, name: string, invitationSent: boolean, linkExpired = false): PendingCompanyRead {
  return {
    user: { id, email: `c${id}@example.com`, role: "COMPANY", is_active: false, created_at: "2026-12-20T10:00:00Z" },
    company_profile: {
      id,
      user_id: id,
      name,
      company_id: "512345678",
      address: "חיפה",
      contact_first_name: "דנה",
      contact_last_name: "לוי",
      contact_mobile_phone: "0501234567",
      created_at: "2026-12-20T10:00:00Z",
    },
    invitation_sent: invitationSent,
    link_expired: linkExpired,
  } as unknown as PendingCompanyRead;
}

// The section's heading carries the count of companies awaiting approval.
function pendingHeading() {
  return screen.findByRole("heading", { name: /ממתינות לאישור/ });
}

describe("AdminCompaniesPage: companies waiting for approval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingCompaniesCache();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    window.history.replaceState({}, "", "/admin/companies?view=pending");
    svc.getActiveCompanies.mockResolvedValue({ items: [], next_cursor: null });
    svc.getPendingCompanies.mockResolvedValue({
      // The API lists those awaiting approval first, then the approved ones not yet activated.
      items: [row(1, "אבטחה פלוס", false), row(2, "נקודת מגן", false), row(3, "שמירה ושירות", false), row(4, "גלבוע מערכות", true)],
      next_cursor: null,
    });
  });

  it("counts only companies awaiting approval, and lists the approved-not-activated one after them, marked", async () => {
    svc.getPendingCompanyCount.mockResolvedValue(3);
    render(
      <MemoryRouter initialEntries={["/admin/companies"]}>
        <AdminCompaniesPage />
      </MemoryRouter>,
    );
    expect(await within(await pendingHeading()).findByText("3")).toBeInTheDocument();
    const marked = await screen.findAllByText("אישור נשלח");
    expect(marked.length).toBeGreaterThan(0);
    expect(screen.getAllByText("גלבוע מערכות").length).toBeGreaterThan(0);
  });

  it("approving a company drops the tab count (and the nav badge, the same store)", async () => {
    svc.getPendingCompanyCount.mockResolvedValueOnce(3).mockResolvedValueOnce(2);
    svc.approveCompany.mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={["/admin/companies"]}>
        <AdminCompaniesPage />
      </MemoryRouter>,
    );
    await within(await pendingHeading()).findByText("3");
    const [approve] = await screen.findAllByRole("button", { name: "אישור" });
    await act(async () => approve.click());
    expect(svc.approveCompany).toHaveBeenCalledWith(1);
    expect(await within(await pendingHeading()).findByText("2")).toBeInTheDocument();
  });

  it("marks an approved company whose link expired, and offers a new link", async () => {
    svc.getPendingCompanyCount.mockResolvedValue(1);
    svc.getPendingCompanies.mockResolvedValue({ items: [row(5, "מגן העמק", false, true)], next_cursor: null });
    svc.approveCompany.mockResolvedValue({});
    render(
      <MemoryRouter initialEntries={["/admin/companies"]}>
        <AdminCompaniesPage />
      </MemoryRouter>,
    );
    expect((await screen.findAllByText("הקישור פג תוקף")).length).toBeGreaterThan(0);
    expect(screen.queryByText("אישור נשלח")).toBeNull();
    const [resend] = await screen.findAllByRole("button", { name: "שליחת מייל אישור חדש" });
    await act(async () => resend.click());
    expect(svc.approveCompany).toHaveBeenCalledWith(5);
    // Re-approved: a live link again, so the expired note gives way to the sent mark.
    expect(screen.queryByText("הקישור פג תוקף")).toBeNull();
    expect((await screen.findAllByText("אישור נשלח")).length).toBeGreaterThan(0);
  });

  it("follows any reload of the shared count", async () => {
    svc.getPendingCompanyCount.mockResolvedValueOnce(3).mockResolvedValueOnce(1);
    render(
      <MemoryRouter initialEntries={["/admin/companies"]}>
        <AdminCompaniesPage />
      </MemoryRouter>,
    );
    await within(await pendingHeading()).findByText("3");
    await act(async () => reloadPendingCompanies());
    expect(await within(await pendingHeading()).findByText("1")).toBeInTheDocument();
  });
});

describe("AdminCompaniesPage headings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetPendingCompaniesCache();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    window.history.replaceState({}, "", "/admin/companies");
    svc.getPendingCompanyCount.mockResolvedValue(0);
    svc.getPendingCompanies.mockResolvedValue({ items: [], next_cursor: null });
    svc.getActiveCompanies.mockResolvedValue({ items: [], next_cursor: null });
    svc.getCompanyProfile.mockResolvedValue({ id: 3, name: "אופק שירותים" });
  });

  function renderAt(path: string) {
    return render(
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/companies/:id?" element={<AdminCompaniesPage />} />
        </Routes>
      </MemoryRouter>,
    );
  }

  it("the list names the page with its own h1 while no record is open", async () => {
    renderAt("/admin/companies");
    expect(await screen.findByRole("heading", { level: 1, name: "חברות" })).toBeInTheDocument();
    expect(document.title).toBe("חברות — RS Recruiting");
  });

  it("drops the list h1 while a record is open: the record's name is the one h1", async () => {
    renderAt("/admin/companies/3");
    // The record loads after the list (and its dialog's jobs): give it room on a busy runner.
    const h1 = await screen.findByRole("heading", { level: 1, name: "אופק שירותים" }, { timeout: 5000 });
    expect(screen.getAllByRole("heading", { level: 1 })).toEqual([h1]);
    expect(document.title).toBe("אופק שירותים — RS Recruiting");
    await waitFor(() => expect(h1).toHaveFocus());
  });
});
