/**
 * Audit P4: closed, the drawer was only aria-hidden, so its 20-odd controls were invisible Tab
 * stops; open, focus stayed on "פתיחת מסננים", Tab walked the job list behind, Escape did
 * nothing and focus never came back.
 */
import { useState } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import MobileFilterDrawer from "@/pages/public/components/MobileFilterDrawer";

function Board() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <main>
        <button type="button" onClick={() => setOpen(true)}>
          פתיחת מסננים
        </button>
        <a href="/jobs/1">job</a>
      </main>
      <MobileFilterDrawer
        open={open}
        onClose={() => setOpen(false)}
        filteredCount={3}
        query=""
        onQueryChange={() => undefined}
        locations={["תל אביב"]}
        selectedLocations={[]}
        onLocationsChange={() => undefined}
        salaryBounds={{ min: 0, max: 0 }}
        salaryRange={[0, 0]}
        onSalaryChange={() => undefined}
        isSalaryActive={false}
        onResetSalary={() => undefined}
        hasActiveFilter={false}
        onClearAll={() => undefined}
      />
    </>
  );
}

const opener = () => screen.getByRole("button", { name: "פתיחת מסננים" });
const panel = () => document.querySelector('[role="dialog"]');

function openDrawer() {
  opener().focus();
  fireEvent.click(opener());
}

describe("MobileFilterDrawer", () => {
  // A phone: below lg, where the drawer exists (jsdom's own window is 1024px wide).
  beforeEach(() =>
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  );
  afterEach(() => vi.unstubAllGlobals());

  it("is inert while closed, so its controls are no Tab stops", () => {
    render(<Board />);
    expect(panel()?.closest("[inert]")).not.toBeNull();
  });

  it("opens modal: focus moves in, the list behind is inert", () => {
    render(<Board />);
    openDrawer();
    expect(panel()?.closest("[inert]")).toBeNull();
    expect(panel()?.contains(document.activeElement)).toBe(true);
    expect(opener().closest("[inert]")).not.toBeNull();
  });

  it("closes on Escape and gives focus back to the filters button", () => {
    render(<Board />);
    openDrawer();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    expect(panel()?.closest("[inert]")).not.toBeNull();
    expect(opener().closest("[inert]")).toBeNull();
    expect(document.activeElement).toBe(opener());
  });

  it("closes from its scrim, which stays clickable while the rest is inert", () => {
    render(<Board />);
    openDrawer();
    const scrim = panel()?.previousElementSibling as HTMLElement;
    expect(scrim).not.toHaveAttribute("inert");
    fireEvent.click(scrim);
    expect(panel()?.closest("[inert]")).not.toBeNull();
    expect(document.activeElement).toBe(opener());
  });
});
