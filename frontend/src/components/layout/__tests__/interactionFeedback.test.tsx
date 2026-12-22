import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import Sidebar from "@/components/layout/Sidebar";
import { buttonClass, interactiveOverlay, interactiveRow, pressGive } from "@/components/ui/buttonStyles";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { LedgerTabs } from "@/pages/admin/home/components/JobLedger";
import { UserRole } from "@/types/enums";

import { routeDirection, travelFrom } from "../routeDirection";

vi.mock("@/hooks/useJobCounts", () => ({ useJobCounts: () => ({ data: [], loading: false, error: null, reload: () => undefined }) }));

const classes = (s: string) => s.split(/\s+/);

describe("interaction feedback presets", () => {
  it("every button gets a hover colour and a press give, and no hover motion", () => {
    for (const variant of ["primary", "quiet", "outline", "link"] as const) {
      const cls = classes(buttonClass({ variant, size: "control" }));
      expect(cls.some((c) => c.startsWith("hover:bg-"))).toBe(true);
      expect(cls).toContain("active:scale-[0.98]");
      expect(cls).toContain("motion-reduce:active:scale-100");
      expect(cls.some((c) => c.startsWith("active:bg-"))).toBe(true);
    }
    // hover is a colour change only: nothing in the presets scales, lifts or moves on hover
    for (const preset of [buttonClass({ variant: "primary" }), pressGive, interactiveRow, interactiveOverlay]) {
      expect(classes(preset).filter((c) => /^hover:(scale|translate|-translate|rotate)/.test(c))).toEqual([]);
    }
  });

  it("rows get a pointer, a hover wash and a deeper wash plus give on press", () => {
    const cls = classes(interactiveRow);
    expect(cls).toEqual(expect.arrayContaining(["cursor-pointer", "hover:bg-wash-hover", "active:bg-wash-selected", "active:scale-[0.99]"]));
    expect(cls).toContain("motion-reduce:active:scale-100");
  });

  it("a pending or disabled control does not give", () => {
    const cls = classes(buttonClass({ variant: "primary" }));
    expect(cls).toContain("disabled:active:scale-100");
    expect(cls).toContain("data-pending:active:scale-100");
    expect(cls).toContain("aria-disabled:active:scale-100");
    expect(cls).toContain("aria-disabled:cursor-default");
  });
});

function authCtx(): AuthContextType {
  return {
    user: { id: 1, email: "a@b.c", role: UserRole.ADMIN, mfaEnabled: true },
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    logout: vi.fn(),
  } as unknown as AuthContextType;
}

describe("selection indicator", () => {
  it("the nav indicator is on the current item only, and moves when the route changes", () => {
    function Go() {
      const navigate = useNavigate();
      return <button onClick={() => navigate("/admin/companies")}>go</button>;
    }
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <AuthContext.Provider value={authCtx()}>
          <Sidebar isOpen={false} onClose={vi.fn()} />
          <Go />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    const inside = (name: RegExp) => screen.getByRole("link", { name }).querySelector("[data-indicator=nav]");
    expect(document.querySelectorAll("[data-indicator=nav]")).toHaveLength(1);
    expect(inside(/משרות/)).not.toBeNull();
    fireEvent.click(screen.getByText("go"));
    expect(document.querySelectorAll("[data-indicator=nav]")).toHaveLength(1);
    expect(inside(/משרות/)).toBeNull();
    expect(screen.getByRole("link", { name: "חברות" }).querySelector("[data-indicator=nav]")).not.toBeNull();
  });

  it("the ledger tab rule is on the selected tab only", () => {
    const { rerender } = render(<LedgerTabs tab="open" onTab={() => undefined} openCount={2} closedCount={1} actions={null} />);
    expect(document.querySelectorAll("[data-indicator=tab]")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /פתוחות|פתוח/ }).querySelector("[data-indicator=tab]")).not.toBeNull();
    rerender(<LedgerTabs tab="closed" onTab={() => undefined} openCount={2} closedCount={1} actions={null} />);
    expect(document.querySelectorAll("[data-indicator=tab]")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /פתוחות|פתוח/ }).querySelector("[data-indicator=tab]")).toBeNull();
  });
});

describe("route transition direction", () => {
  it("forward (deeper, sideways, job to job) enters from the left in RTL; Back reverses it", () => {
    expect(routeDirection("/admin", "/admin/jobs/1", "PUSH")).toBe("forward");
    expect(routeDirection("/admin/jobs/1", "/admin/jobs/2", "PUSH")).toBe("forward");
    expect(routeDirection("/admin/companies", "/admin/candidates", "PUSH")).toBe("forward");
    expect(routeDirection("/admin/jobs/1", "/admin", "PUSH")).toBe("back");
    expect(routeDirection("/admin/jobs/2", "/admin/jobs/1", "POP", { from: 2, to: 1 })).toBe("back");
    // the browser's Forward is a POP too, but to a later history entry: it must not reverse
    expect(routeDirection("/admin", "/admin/jobs/1", "POP", { from: 3, to: 4 })).toBe("forward");
    expect(routeDirection("/admin/jobs/1", "/admin", "POP", { from: 4, to: 3 })).toBe("back");
    expect(routeDirection("/admin/jobs/2", "/admin/jobs/1", "POP", { from: 5, to: 4 })).toBe("back");
    expect(routeDirection("/admin/jobs/1", "/admin/jobs/2", "POP", { from: 4, to: 5 })).toBe("forward");
    const px = 8;
    expect(travelFrom("forward", px)).toBe(-px);
    expect(travelFrom("back", px)).toBe(px);
  });
});
