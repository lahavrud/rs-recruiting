import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import { resetAdminOverviewShared } from "@/hooks/useAdminOverview";
import { resetJobCountsCache } from "@/hooks/useJobCounts";
import { resetPendingCompaniesCache } from "@/hooks/usePendingCompanies";
import {
  approveCompany,
  getActiveCompanies,
  getPendingCompanies,
  getPendingCompanyCount,
} from "@/services/adminCompanies";
import { getInvites } from "@/services/adminInvites";
import { getJobApplicationCounts } from "@/services/adminJobs";
import { getAdminOverview } from "@/services/adminOverview";
import type { ActiveCompanyRead, PendingCompanyRead } from "@/types/companies";
import type { JobApplicationCounts } from "@/types/jobs";

import CompaniesList from "../CompaniesList";

vi.mock("@/services/adminCompanies", () => ({
  getActiveCompanies: vi.fn(),
  getPendingCompanies: vi.fn(),
  getPendingCompanyCount: vi.fn(),
  approveCompany: vi.fn(),
  rejectCompany: vi.fn(),
  adminCreateCompany: vi.fn(),
}));
vi.mock("@/services/adminInvites", () => ({
  getInvites: vi.fn(),
  createInvite: vi.fn(),
  resendInvite: vi.fn(),
  revokeInvite: vi.fn(),
  deleteInvite: vi.fn(),
}));
vi.mock("@/services/adminJobs", () => ({ getJobApplicationCounts: vi.fn() }));
vi.mock("@/services/adminOverview", () => ({ getAdminOverview: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));

function profile(id: number, name: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name,
    user_id: id + 100,
    contact_first_name: "שירה",
    contact_last_name: "נחום",
    contact_mobile_phone: "054-1234567",
    contact_landline_phone: null,
    contact_email: `c${id}@test.com`,
    created_at: "2026-03-14T08:00:00Z",
    ...over,
  } as unknown as ActiveCompanyRead["company_profile"];
}

const ACTIVE: ActiveCompanyRead[] = [
  { user: { id: 101, email: "c1@test.com", is_active: true } as ActiveCompanyRead["user"], company_profile: profile(1, "מגן אבטחה") },
  { user: null, company_profile: profile(2, "ניקיון פלוס", { contact_first_name: "יוסי", contact_last_name: "ממן" }) },
];

const PENDING = [
  {
    user: { id: 501, email: "new@test.com", created_at: "2026-12-20T10:00:00Z" },
    company_profile: profile(9, "אופק שירותים", { contact_first_name: "עידו", contact_last_name: "ברק" }),
    invitation_sent: false,
  },
] as unknown as PendingCompanyRead[];

function job(over: Partial<JobApplicationCounts>): JobApplicationCounts {
  return {
    job_id: 1,
    title: "משרה",
    job_status: "PUBLISHED",
    company_id: 1,
    company_name: "מגן אבטחה",
    counts: {},
    new_candidates: [],
    last_application_at: null,
    stale: false,
    ...over,
  };
}

const page = <T,>(items: T[]) => ({ items, next_cursor: null });

function Search() {
  const { search } = useLocation();
  return <output data-testid="search">{search}</output>;
}

function renderList(path = "/admin/companies") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CompaniesList />
      <Search />
    </MemoryRouter>,
  );
}

/** The sort menu from the keyboard: Enter on the trigger opens it, Enter on an item picks it. */
async function chooseSort(label: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /^מיון/ }), { key: "Enter" });
  const item = await screen.findByRole("menuitemradio", { name: label });
  item.focus();
  fireEvent.keyDown(item, { key: "Enter" });
}

const INVITE = {
  id: 1,
  email: "hr@keshet.example.com",
  company_name: "קשת אבטחה",
  contact_first_name: null,
  contact_last_name: null,
  status: "PENDING",
  created_at: "2026-12-20T10:00:00Z",
  expires_at: "2026-12-27T10:00:00Z",
  created_by_admin_id: 1,
};

describe("CompaniesList", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetJobCountsCache();
    resetAdminOverviewShared();
    resetPendingCompaniesCache();
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    );
    vi.mocked(getActiveCompanies).mockResolvedValue(page(ACTIVE));
    vi.mocked(getPendingCompanies).mockResolvedValue(page(PENDING));
    vi.mocked(getPendingCompanyCount).mockResolvedValue(1);
    vi.mocked(getInvites).mockResolvedValue(page([]));
    vi.mocked(getJobApplicationCounts).mockResolvedValue([
      job({ job_id: 7, title: "מאבטח", counts: { PENDING_ADMIN_REVIEW: 3 } }),
      job({ job_id: 8, title: "סייר" }),
      job({ job_id: 9, title: "משרה סגורה", job_status: "CLOSED" }),
    ]);
    vi.mocked(getAdminOverview).mockResolvedValue({
      inbox: { pending_companies: 1, pending_invites: 2 },
      stats: { active_companies: 2 },
    } as never);
  });

  it("puts the companies waiting for approval on top, with approve", async () => {
    vi.mocked(approveCompany).mockResolvedValue({} as never);
    renderList();
    const pending = await screen.findByRole("region", { name: /ממתינות לאישור/ });
    expect(await within(pending).findByText("1")).toBeInTheDocument();
    expect(within(pending).getByText("אופק שירותים")).toBeInTheDocument();
    // The contact person is its own direction, the line around it is not.
    expect(within(pending).getByText("עידו ברק")).toHaveAttribute("dir", "auto");
    expect(within(pending).getByText("עידו ברק").closest("p")).not.toHaveAttribute("dir");
    fireEvent.click(within(pending).getByRole("button", { name: /^אישור: / }));
    await waitFor(() => expect(approveCompany).toHaveBeenCalledWith(501));
  });

  it("opens a waiting company's page from its name, and keeps only reject in its menu", async () => {
    renderList();
    const pending = await screen.findByRole("region", { name: /ממתינות לאישור/ });
    expect(within(pending).getByRole("link", { name: "אופק שירותים" })).toHaveAttribute("href", "/admin/companies/9");
    fireEvent.keyDown(within(pending).getByRole("button", { name: /^פעולות נוספות: / }), { key: "Enter" });
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["דחייה"]);
  });

  it("shows no pending section when none wait", async () => {
    vi.mocked(getPendingCompanies).mockResolvedValue(page([]));
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    expect(screen.queryByRole("region", { name: /ממתינות לאישור/ })).not.toBeInTheDocument();
  });

  it("lists each company with its open jobs and contact, linking to its page", async () => {
    renderList();
    expect(await screen.findByRole("link", { name: "מגן אבטחה" })).toHaveAttribute("href", "/admin/companies/1");
    expect(await screen.findByRole("link", { name: /מאבטח/ })).toHaveAttribute("href", "/admin/jobs/7");
    // An open job's title and the contact person are their own direction, on an inline span inside the line.
    const row = screen.getByRole("link", { name: "מגן אבטחה" }).closest("li")!;
    expect(within(row).getByText("מאבטח")).toHaveAttribute("dir", "auto");
    const contactName = within(row).getByText("שירה נחום");
    expect(contactName).toHaveAttribute("dir", "auto");
    expect(contactName.closest("p")).not.toHaveAttribute("dir");
    expect(screen.getByText("2 משרות פתוחות")).toBeInTheDocument();
    expect(screen.getByText("3 חדשים")).toBeInTheDocument();
    expect(screen.queryByText("משרה סגורה")).not.toBeInTheDocument();
    expect(screen.getByText("אין משרות פתוחות")).toBeInTheDocument();
    const contact = screen.getByRole("group", { name: "יצירת קשר עם מגן אבטחה" });
    expect(within(contact).getByRole("link", { name: /וואטסאפ|WhatsApp/i })).toHaveAttribute(
      "href",
      expect.stringContaining("wa.me/972541234567"),
    );
    // A company's contact person is greeted formally, by first name, never by the company's name.
    const wa = within(contact).getByRole("link", { name: /וואטסאפ/ }).getAttribute("href") ?? "";
    expect(new URL(wa).searchParams.get("text")).toBe("שלום שירה, כאן RS Recruiting.");
  });

  it("shows when each company joined", async () => {
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    expect(screen.getAllByText(/הצטרפה ב־14 במרץ 2026/)).toHaveLength(1);
    // The one with no account never joined: the team added it.
    expect(screen.getByText(/נוספה ב־14 במרץ 2026/)).toBeInTheDocument();
  });

  it("asks the server for the companies by name, A to Z, unless the URL says otherwise", async () => {
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    expect(getActiveCompanies).toHaveBeenLastCalledWith({ cursor: null, sort: "name", order: "asc" });
    expect(screen.getByRole("button", { name: /^מיון/ })).toHaveTextContent("שם (א-ת)");
  });

  it("reads the sort from the URL and fetches that order from the first page", async () => {
    renderList("/admin/companies?sort=joined&order=asc");
    await screen.findByRole("link", { name: "מגן אבטחה" });
    expect(getActiveCompanies).toHaveBeenCalledWith({ cursor: null, sort: "created_at", order: "asc" });
    expect(screen.getByRole("button", { name: /^מיון/ })).toHaveTextContent("הצטרפות: מהישנה לחדשה");
  });

  it("sorts by join date, newest first, from the keyboard, and keeps it in the URL", async () => {
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    vi.mocked(getActiveCompanies).mockResolvedValue(page([ACTIVE[1], ACTIVE[0]]));

    await chooseSort("הצטרפות: מהחדשה לישנה");

    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent("?sort=joined"));
    expect(getActiveCompanies).toHaveBeenLastCalledWith({ cursor: null, sort: "created_at", order: "desc" });
    const names = (await screen.findAllByRole("link", { name: /ניקיון פלוס|מגן אבטחה/ })).map((l) => l.textContent);
    expect(names).toEqual(["ניקיון פלוס", "מגן אבטחה"]);
    expect(screen.getByRole("button", { name: /^מיון/ })).toHaveTextContent("הצטרפות: מהחדשה לישנה");

    // Back to the default leaves no param behind.
    await chooseSort("שם (א-ת)");
    await waitFor(() => expect(screen.getByTestId("search")).toBeEmptyDOMElement());
  });

  it("filters the loaded companies by name and contact", async () => {
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "יוסי" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "מגן אבטחה" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "ניקיון פלוס" })).toBeInTheDocument();
  });

  it("counts the approved rows whose link is out apart, quietly", async () => {
    vi.mocked(getPendingCompanies).mockResolvedValue(
      page([
        ...PENDING,
        {
          user: { id: 502, email: "sent@test.com", created_at: "2026-12-19T10:00:00Z" },
          company_profile: profile(10, "קו ישר"),
          invitation_sent: true,
        },
      ] as unknown as PendingCompanyRead[]),
    );
    renderList();
    const pending = await screen.findByRole("region", { name: /ממתינות לאישור/ });
    expect(await within(pending).findByText("אישור אחד נשלח")).toBeInTheDocument();
    // Only "אישור" is filled: the re-send is the quiet button.
    expect(within(pending).getByRole("button", { name: /^שליחת מייל אישור חדש: / }).className).not.toBe(
      within(pending).getByRole("button", { name: /^אישור: / }).className,
    );
  });

  it("says no results once, and hides the pending section, when nothing matches", async () => {
    renderList();
    await screen.findByRole("region", { name: /ממתינות לאישור/ });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "אין כזה" } });
    await waitFor(() => expect(screen.queryByRole("region", { name: /ממתינות לאישור/ })).not.toBeInTheDocument());
    expect(screen.getAllByText("אין תוצאות לחיפוש הזה.")).toHaveLength(1);
  });

  it("shows no 'no results' under a pending match", async () => {
    renderList();
    await screen.findByRole("link", { name: "מגן אבטחה" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "אופק" } });
    await waitFor(() => expect(screen.queryByRole("link", { name: "מגן אבטחה" })).not.toBeInTheDocument());
    expect(screen.getByRole("region", { name: /ממתינות לאישור/ })).toBeInTheDocument();
    expect(screen.queryByText("אין תוצאות לחיפוש הזה.")).not.toBeInTheDocument();
  });

  it("keeps the sent invites collapsed until opened", async () => {
    vi.mocked(getInvites).mockResolvedValue(page([{ ...INVITE, contact_first_name: "רון", contact_last_name: "לוי" }] as never));
    renderList();
    const toggle = await screen.findByRole("button", { name: /הזמנות שנשלחו/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("hr@keshet.example.com")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByText("hr@keshet.example.com")).toBeInTheDocument();
    // The invited company and its contact are each their own direction, the line around them is not.
    expect(screen.getByText("קשת אבטחה")).toHaveAttribute("dir", "auto");
    expect(screen.getByText("רון לוי")).toHaveAttribute("dir", "auto");
    expect(screen.getByText("רון לוי").closest("p")).not.toHaveAttribute("dir");
  });

  it("opens the invites for ?view=invites", async () => {
    renderList("/admin/companies?view=invites");
    expect(await screen.findByRole("button", { name: /הזמנות שנשלחו/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("drops ?view= and ?action= from the address once read, so a reload doesn't reopen the form", async () => {
    renderList("/admin/companies?view=invites&action=invite");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId("search")).toHaveTextContent(/^$/));
  });

  it("finds an invite through the page's search: the section opens and counts the matches", async () => {
    vi.mocked(getInvites).mockResolvedValue(page([INVITE] as never));
    renderList();
    const toggle = await screen.findByRole("button", { name: /הזמנות שנשלחו/ });
    await screen.findByRole("link", { name: "מגן אבטחה" });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "קשת" } });
    expect(await screen.findByText("hr@keshet.example.com")).toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    // The chevron follows the section, not only the hand toggle.
    expect(toggle.querySelector("svg")).toHaveClass("rotate-180");
    expect(toggle).toHaveTextContent("אחת תואמת לחיפוש");
    // The hit is below; the list above doesn't also say "no results".
    expect(screen.queryByText("אין תוצאות לחיפוש הזה.")).not.toBeInTheDocument();

    // Folded by hand, it stays folded for that query.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle.querySelector("svg")).not.toHaveClass("rotate-180");
  });

  it("says when an expired invite ran out, not that it is valid until then", async () => {
    vi.mocked(getInvites).mockResolvedValue(
      page([
        { ...INVITE, id: 2, email: "old@x.example.com", status: "EXPIRED", expires_at: "2020-01-01T10:00:00Z" },
        { ...INVITE, id: 3, email: "live@x.example.com", expires_at: "2099-01-01T10:00:00Z" },
      ] as never),
    );
    renderList();
    fireEvent.click(await screen.findByRole("button", { name: /הזמנות שנשלחו/ }));
    const expired = (await screen.findByText("old@x.example.com")).closest("li")!;
    expect(expired).toHaveTextContent("פג ב־");
    expect(expired).not.toHaveTextContent("בתוקף עד");
    expect(screen.getByText("live@x.example.com").closest("li")!).toHaveTextContent("בתוקף עד");
  });

  it("drops the separating dot when a search leaves only sent approvals", async () => {
    vi.mocked(getPendingCompanies).mockResolvedValue(
      page([
        ...PENDING,
        {
          user: { id: 502, email: "sent@test.com", created_at: "2026-12-19T10:00:00Z" },
          company_profile: profile(10, "קו ישר"),
          invitation_sent: true,
        },
      ] as unknown as PendingCompanyRead[]),
    );
    renderList();
    await screen.findByRole("region", { name: /ממתינות לאישור/ });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "קו ישר" } });
    const heading = await screen.findByRole("heading", { name: /ממתינות לאישור/ });
    // The search lands after its debounce: then the list holds only the sent row.
    await waitFor(() => expect(screen.queryByText("אופק שירותים")).not.toBeInTheDocument());
    expect(heading).toHaveTextContent("אישור אחד נשלח");
    expect(heading).not.toHaveTextContent("·");
  });

  it("re-sends an expired approval link from the pending section", async () => {
    vi.mocked(getPendingCompanies).mockResolvedValue(
      page([{ ...PENDING[0], invitation_sent: false, link_expired: true }] as unknown as PendingCompanyRead[]),
    );
    vi.mocked(approveCompany).mockResolvedValue({} as never);
    renderList();
    const pending = await screen.findByRole("region", { name: /ממתינות לאישור/ });
    expect(within(pending).getByText("הקישור פג תוקף")).toBeInTheDocument();
    fireEvent.click(within(pending).getByRole("button", { name: /^שליחת מייל אישור חדש: / }));
    await waitFor(() => expect(approveCompany).toHaveBeenCalledWith(501));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("מייל האישור נשלח מחדש"));
  });
});
