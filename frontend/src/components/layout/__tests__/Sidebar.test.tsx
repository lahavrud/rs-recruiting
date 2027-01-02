import { useState } from "react";

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import Header from "@/components/layout/Header";
import Sidebar from "@/components/layout/Sidebar";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { UNRESOLVED_RECORD_STATE } from "@/pages/admin/legacyRoutes";
import { UserRole } from "@/types/enums";

vi.mock("@/hooks/useJobCounts", () => {
  // `n` candidates who applied today.
  const fresh = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      application_id: i + 1,
      candidate_id: i + 1,
      full_name: `c${i}`,
      applied_at: new Date().toISOString(),
    }));
  // Two open jobs (new: 3 + 2) and a closed one whose new candidates must not count.
  const job = (job_id: number, job_status: string, n: number) => ({
    job_id,
    title: String(job_id),
    job_status,
    counts: { PENDING_ADMIN_REVIEW: n },
    new_candidates: fresh(n),
  });
  return {
    useJobCounts: () => ({
      data: [job(1, "PUBLISHED", 3), job(2, "PUBLISHED", 2), job(3, "closed", 9)],
      loading: false,
      error: null,
      reload: () => undefined,
    }),
  };
});

// No company waits for approval here, so the companies badge stays hidden.
vi.mock("@/hooks/usePendingCompanies", () => ({
  usePendingCompanies: () => ({ data: 0, loading: false, error: null, reload: () => undefined }),
}));

function renderWith(
  role: string,
  path: string,
  ui = <Sidebar isOpen={false} onClose={vi.fn()} />,
  state?: unknown,
) {
  const ctx = {
    user: { id: 1, email: "a@b.c", role, mfaEnabled: true },
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    logout: vi.fn(),
  } as unknown as AuthContextType;
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <AuthContext.Provider value={ctx}>{ui}</AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("Sidebar", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows exactly four admin items and one badge, on the home item", () => {
    renderWith(UserRole.ADMIN, "/admin");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "/admin",
      "/admin/companies",
      "/admin/candidates",
      "/admin/settings",
    ]);
    expect(screen.getByRole("link", { name: "משרות 5" })).toHaveAttribute("aria-current", "page");
    // A count of 0 shows no badge.
    expect(screen.getByRole("link", { name: "חברות" })).toBeInTheDocument();
    expect(screen.queryByText("מעסיקים")).not.toBeInTheDocument();
    expect(screen.queryByText("גיוס")).not.toBeInTheDocument();
    expect(screen.queryByText("מועמדויות")).not.toBeInTheDocument();
  });

  it("collapses to an icon rail on the job page only", () => {
    const { container, unmount } = renderWith(UserRole.ADMIN, "/admin/jobs/12");
    expect(container.querySelector("aside")).toHaveClass("md:w-14");
    // Items keep their accessible names while the label is hidden, and a tooltip (not a native
    // title, which keyboard and touch never show) shows the label beside the icon.
    const companies = screen.getByRole("link", { name: "חברות" });
    expect(companies).not.toHaveAttribute("title");
    const tip = companies.querySelector("[data-tooltip]");
    expect(tip).toHaveTextContent("חברות");
    expect(tip).toHaveClass("group-focus-visible:opacity-100", "max-md:hidden");
    // The label is only visually hidden, so the name stays the label (WCAG 2.5.3).
    expect(within(companies).getByText("חברות", { ignore: '[aria-hidden="true"]' })).toHaveClass("md:sr-only");
    // The jobs tooltip reads as its name does: the rail shows the count only as a dot.
    expect(screen.getByRole("link", { name: "משרות 5" }).querySelector("[data-tooltip]")).toHaveTextContent("משרות 5");
    expect(screen.getByRole("button", { name: "התנתקות" }).querySelector("[data-tooltip]")).toHaveTextContent("התנתקות");
    unmount();
    const home = renderWith(UserRole.ADMIN, "/admin");
    expect(home.container.querySelector("aside")).not.toHaveClass("md:w-14");
    // Expanded, the visible label is the name, so no tooltip repeats it.
    expect(screen.getByRole("link", { name: "חברות" }).querySelector("[data-tooltip]")).toBeNull();
  });

  it("collapses on the old record's address, which lands on the job page", () => {
    const { container, unmount } = renderWith(UserRole.ADMIN, "/admin/applications/5");
    expect(container.querySelector("aside")).toHaveClass("md:w-14");
    unmount();
    // Once the address is known to lead nowhere (not found, failed), the full nav returns.
    const nowhere = renderWith(UserRole.ADMIN, "/admin/applications/99", undefined, UNRESOLVED_RECORD_STATE);
    expect(nowhere.container.querySelector("aside")).not.toHaveClass("md:w-14");
  });

  it("leaves the company sidebar as it was", () => {
    renderWith(UserRole.COMPANY, "/company/jobs");
    expect(screen.getByRole("link", { name: "המשרות שלי" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "חברות" })).not.toBeInTheDocument();
  });
});

// Audit X5: below md the off-canvas sidebar was tabbable while closed, opening it left focus on
// the menu button with the page behind still tabbable, and the button had no state.
function PhoneShell() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <Header onMenuToggle={() => setIsOpen((o) => !o)} isMenuOpen={isOpen} />
      <Sidebar isOpen={isOpen} onClose={() => setIsOpen(false)} />
      <main>
        <a href="/page">page</a>
      </main>
    </>
  );
}

describe("Sidebar as the phone's off-canvas menu", () => {
  // A phone: below md, where the sidebar is off-canvas (jsdom's own window is 1024px wide).
  beforeEach(() =>
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
  afterEach(() => vi.unstubAllGlobals());

  const menuButton = () => screen.getByRole("button", { name: "פתיחת תפריט ניווט" });

  it("is hidden while closed, so its links are no Tab stops", () => {
    const { container } = renderWith(UserRole.ADMIN, "/admin", <PhoneShell />);
    expect(container.querySelector("aside")).toHaveClass("max-md:invisible");
    // It scrolls on a short screen: settings and log out (the admin's only way out) sit at its foot.
    expect(container.querySelector("aside")).toHaveClass("max-md:overflow-y-auto");
    expect(menuButton()).toHaveAttribute("aria-expanded", "false");
    expect(menuButton()).toHaveAttribute("aria-controls", container.querySelector("aside")?.id);
  });

  it("opens modal: focus on its close button, the page behind inert", () => {
    const { container } = renderWith(UserRole.ADMIN, "/admin", <PhoneShell />);
    menuButton().focus();
    fireEvent.click(menuButton());
    expect(menuButton()).toHaveAttribute("aria-expanded", "true");
    expect(container.querySelector("aside")).not.toHaveClass("max-md:invisible");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "סגירת תפריט ניווט" }));
    expect(screen.getByRole("link", { name: "page" }).closest("main")).toHaveAttribute("inert");
    expect(menuButton().closest("header")).toHaveAttribute("inert");
  });

  it("closes on Escape and gives focus back to the menu button", () => {
    const { container } = renderWith(UserRole.ADMIN, "/admin", <PhoneShell />);
    menuButton().focus();
    fireEvent.click(menuButton());
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(container.querySelector("aside")).toHaveClass("max-md:invisible");
    expect(container.querySelector("main")).not.toHaveAttribute("inert");
    expect(document.activeElement).toBe(menuButton());
  });
});

describe("person search", () => {
  it("opens from the sidebar on every admin page, the job page's rail included", async () => {
    renderWith(UserRole.ADMIN, "/admin/jobs/12");
    fireEvent.click(screen.getByRole("button", { name: "חיפוש מועמד" }));
    expect(await screen.findByRole("dialog", { name: "חיפוש מועמד" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveFocus();
  });

  it("returns focus to the sidebar row when the search is closed", async () => {
    renderWith(UserRole.ADMIN, "/admin/jobs/12");
    const row = screen.getByRole("button", { name: "חיפוש מועמד" });
    row.focus();
    fireEvent.click(row);
    const dialog = await screen.findByRole("dialog", { name: "חיפוש מועמד" });
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveFocus());
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(row));
  });

  it("is an icon in the top bar for the phone, for admins only (no field until opened)", () => {
    const { unmount } = renderWith(UserRole.ADMIN, "/admin", <Header onMenuToggle={vi.fn()} />);
    const button = screen.getByRole("button", { name: "חיפוש מועמד" });
    expect(button.parentElement).toHaveClass("md:hidden");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    unmount();

    renderWith(UserRole.COMPANY, "/company/jobs", <Header onMenuToggle={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "חיפוש מועמד" })).not.toBeInTheDocument();
    renderWith(UserRole.COMPANY, "/company/jobs");
    expect(screen.queryByRole("button", { name: "חיפוש מועמד" })).not.toBeInTheDocument();
  });

  it("pins settings to the foot of the nav, apart from the work", () => {
    renderWith(UserRole.ADMIN, "/admin/settings");
    const settings = screen.getByRole("link", { name: "הגדרות" });
    expect(settings).toHaveAttribute("aria-current", "page");
    const foot = settings.closest("ul");
    expect(foot).toHaveClass("mt-auto");
    expect(foot?.querySelectorAll("a")).toHaveLength(1);
  });
});

// Audit R5 (2027-01): the admin bar's role pill and email went, and log out moved out of the
// phone's most-tapped corner into the nav's foot, the one place for it at every width.
describe("the admin account: log out in the nav's foot", () => {
  it("logs out from the foot, under settings, and the admin bar has no log out, email or role", () => {
    const { container } = renderWith(UserRole.ADMIN, "/admin", <PhoneShell />);
    const header = container.querySelector("header") as HTMLElement;
    expect(within(header).queryByText("התנתקות")).not.toBeInTheDocument();
    expect(within(header).queryByText("a@b.c")).not.toBeInTheDocument();
    expect(within(header).queryByText("מנהל מערכת")).not.toBeInTheDocument();

    const logout = screen.getByRole("button", { name: "התנתקות" });
    expect(logout.closest("ul")).toBe(screen.getByRole("link", { name: "הגדרות" }).closest("ul"));
  });

  it("calls logout", () => {
    const logout = vi.fn();
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthContext.Provider
          value={{ user: { id: 1, email: "a@b.c", role: UserRole.ADMIN, mfaEnabled: true }, isAuthenticated: true, isInitializing: false, isLoggingOut: false, logout } as unknown as AuthContextType}
        >
          <Sidebar isOpen={false} onClose={vi.fn()} />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "התנתקות" }));
    expect(logout).toHaveBeenCalledOnce();
  });

  it("leaves the company and candidate bars their email, role and log out", () => {
    renderWith(UserRole.COMPANY, "/company/jobs", <PhoneShell />);
    const header = document.querySelector("header") as HTMLElement;
    expect(within(header).getByText("a@b.c")).toBeInTheDocument();
    expect(within(header).getByText("חברה")).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "התנתקות" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "התנתקות" })).toHaveLength(1);
  });
});
