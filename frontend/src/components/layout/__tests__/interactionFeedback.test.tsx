import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import "@/i18n";
import Sidebar from "@/components/layout/Sidebar";
import { buttonClass, interactiveOverlay, interactiveRow, pressGive } from "@/components/ui/interaction";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import { interactive } from "@/design/interactive";
import CompanyRow from "@/pages/admin/companies/components/CompanyRow";
import { LedgerTabs } from "@/pages/admin/home/components/JobLedger";
import { UserRole } from "@/types/enums";

import { routeDirection, travelFrom, UP_STATE } from "../routeDirection";

vi.mock("@/hooks/useJobCounts", () => ({ useJobCounts: () => ({ data: [], loading: false, error: null, reload: () => undefined }) }));

const classes = (s: string) => s.split(/\s+/);

describe("interaction feedback presets", () => {
  it("every button gets a hover colour and a press give, and no hover motion", () => {
    for (const variant of ["primary", "quiet", "outline", "link"] as const) {
      const cls = classes(buttonClass({ variant, size: "control" }));
      expect(cls.some((c) => c.startsWith("hover:bg-"))).toBe(true);
      // The 2% give comes from the --press-scale token (0.98, pinned in themeTokens.test.ts).
      expect(cls).toContain("active:scale-(--press-scale)");
      expect(cls).toContain("motion-reduce:active:scale-100");
      expect(cls.some((c) => c.startsWith("active:bg-"))).toBe(true);
    }
    // hover is a colour change only: nothing in the presets scales, lifts or moves on hover
    for (const preset of [buttonClass({ variant: "primary" }), pressGive, interactiveRow, interactiveOverlay, ...Object.values(interactive)]) {
      expect(classes(preset).filter((c) => /^hover:(scale|translate|-translate|rotate)/.test(c))).toEqual([]);
    }
  });

  it("rows get a pointer, a hover wash and a deeper wash plus give on press", () => {
    const cls = classes(interactiveRow);
    expect(cls).toEqual(expect.arrayContaining(["cursor-pointer", "hover:bg-wash-hover", "active:bg-wash-selected", "active:scale-[0.99]"]));
    expect(cls).toContain("motion-reduce:active:scale-100");
  });

  it("items and icon buttons give on press with a deeper wash; links sink", () => {
    for (const preset of [interactive.item, interactive.icon]) {
      const cls = classes(preset);
      expect(cls).toEqual(expect.arrayContaining(["cursor-pointer", "hover:bg-wash-hover", "active:bg-wash-selected", "active:scale-(--press-scale)"]));
      expect(cls).toContain("motion-reduce:active:scale-100");
    }
    expect(classes(interactive.link)).toEqual(expect.arrayContaining(["active:translate-y-(--press-sink)", "motion-reduce:active:translate-y-0"]));
  });

  it("a link answers on hover even when it rests at the hover colour: an underline, not only a colour", () => {
    const cls = classes(interactive.link);
    expect(cls).toEqual(expect.arrayContaining(["hover:text-fg", "hover:underline", "hover:decoration-fg/50", "decoration-transparent"]));
    // a tab is marked by its sliding indicator, so it keeps the colour change alone
    expect(classes(interactive.tab)).not.toContain("hover:underline");
  });

  it("an overlay row washes with tokens, and not while a nested control other than its cover link is hovered or pressed", () => {
    const cls = classes(interactive.overlay);
    const nested = ":is(a:not(.interactive-cover),button)";
    expect(cls).toContain(`hover:not-has-[${nested}:hover]:before:bg-wash-hover`);
    expect(cls).toContain(`active:not-has-[${nested}:active]:before:bg-wash-selected`);
    expect(cls.filter((c) => /white|#/.test(c))).toEqual([]);
    // the cover link is what the wash speaks for, so it carries the marker the selector skips
    expect(classes(interactive.cover)).toEqual(expect.arrayContaining(["interactive-cover", "after:absolute", "after:inset-0"]));
    // a clickable table row follows the same rule
    expect(classes(interactive.tableRow)).toContain("hover:not-has-[:is(a,button):hover]:bg-wash-hover");
  });

  it("an overlay row's cover link carries the marker the wash keys on (without it the row never washes)", () => {
    const profile = {
      id: 7, name: "מבני הצפון", contact_first_name: "דנה", contact_last_name: "כהן", contact_email: null,
      contact_mobile_phone: null, created_at: "2026-12-01T00:00:00Z",
    };
    const row = { company_profile: profile, user: null } as unknown as Parameters<typeof CompanyRow>[0]["row"];
    render(
      <MemoryRouter>
        <ul>
          <CompanyRow row={row} jobs={[]} />
        </ul>
      </MemoryRouter>,
    );
    const cover = screen.getByRole("link", { name: /מבני הצפון/ });
    expect(cover.getAttribute("href")).toBe("/admin/companies/7");
    expect(cover.className).toContain(interactive.cover);
    expect(cover.closest("li")?.className).toContain(interactive.overlay);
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
  it("only the browser's Back and an explicit up-link read as back; every other PUSH is forward", () => {
    expect(routeDirection("PUSH")).toBe("forward");
    // a sidebar click to a shallower route (job to home) is still forward
    expect(routeDirection("PUSH", undefined, null)).toBe("forward");
    expect(routeDirection("PUSH", undefined, { up: false })).toBe("forward");
    expect(routeDirection("PUSH", undefined, UP_STATE)).toBe("back");
    expect(routeDirection("REPLACE")).toBe("forward");
    expect(routeDirection("POP", { from: 2, to: 1 })).toBe("back");
    expect(routeDirection("POP", { from: 5, to: 4 })).toBe("back");
    // the browser's Forward is a POP too, but to a later history entry: it must not reverse
    expect(routeDirection("POP", { from: 3, to: 4 })).toBe("forward");
    const px = 8;
    expect(travelFrom("forward", px)).toBe(-px);
    expect(travelFrom("back", px)).toBe(px);
  });
});
