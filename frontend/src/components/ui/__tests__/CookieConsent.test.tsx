/**
 * Site audit B15: on a phone's first visit the cookie card covered about a
 * third of the screen, sat over the apply bar until answered, and showed
 * over the auth forms.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import CookieConsent from "@/components/ui/CookieConsent";
import { openCookieSettings } from "@/components/ui/cookieConsentUtils";
import i18n from "@/i18n";
import { getConsent, saveConsent } from "@/utils/consent";

const t = (key: string) => i18n.t(key);
const SHEET_VAR = "--cookie-sheet-h";
const SHEET_PX = 96;

function ToJobs() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/jobs")}>
      to-jobs
    </button>
  );
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToJobs />
      <CookieConsent />
    </MemoryRouter>,
  );
}

function setPhone(isPhone: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: isPhone && query.includes("min-width: 40rem"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(SHEET_PX);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  document.documentElement.style.removeProperty(SHEET_VAR);
});

describe("CookieConsent", () => {
  it.each(["/login", "/register-candidate", "/register", "/forgot-password", "/reset-password", "/activate"])(
    "waits out the auth form at %s and shows on the next page",
    (path) => {
      renderAt(path);
      expect(screen.queryByRole("button", { name: t("cookies:acceptAll") })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "to-jobs" }));
      expect(screen.getByRole("button", { name: t("cookies:acceptAll") })).toBeInTheDocument();
    },
  );

  it("on a phone, publishes its height so the page and the apply bars clear it", () => {
    setPhone(true);
    renderAt("/jobs/11");
    expect(document.documentElement.style.getPropertyValue(SHEET_VAR)).toBe(`${SHEET_PX}px`);
  });

  it("clears the height once answered, with the same consent saved as before", () => {
    vi.useFakeTimers();
    setPhone(true);
    renderAt("/jobs/11");

    fireEvent.click(screen.getByRole("button", { name: t("cookies:essentialOnly") }));
    act(() => vi.runAllTimers());

    expect(screen.queryByRole("button", { name: t("cookies:acceptAll") })).toBeNull();
    expect(document.documentElement.style.getPropertyValue(SHEET_VAR)).toBe("");
    expect(getConsent()?.analytics).toBe(false);
  });

  it("drops the reserved room as soon as the sheet starts closing", () => {
    vi.useFakeTimers();
    setPhone(true);
    renderAt("/jobs/11");
    expect(document.documentElement.style.getPropertyValue(SHEET_VAR)).toBe(`${SHEET_PX}px`);

    fireEvent.click(screen.getByRole("button", { name: t("cookies:acceptAll") }));
    // Still sliding away, not yet unmounted.
    expect(screen.getByRole("button", { name: t("cookies:acceptAll") })).toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue(SHEET_VAR)).toBe("");
  });

  it("gives accept and reject the same quiet outline, with no copper fill", () => {
    renderAt("/jobs/11");
    const accept = screen.getByRole("button", { name: t("cookies:acceptAll") });
    const reject = screen.getByRole("button", { name: t("cookies:essentialOnly") });
    expect(accept.className).toBe(reject.className);
    expect(accept.className).toContain("border");
    expect(accept.className).not.toMatch(/\bbg-/);
  });

  it("sets its text at 14px on a phone and keeps the small print from sm up", () => {
    renderAt("/jobs/11");
    const text = screen.getByText(t("cookies:banner"));
    expect(text.className.split(" ")).toEqual(expect.arrayContaining(["text-sm", "sm:text-(length:--fs-label)"]));
    expect(text.className).not.toMatch(/(^|\s)text-\[11px\]/);
  });

  it("does not reserve room from sm up, where it is a corner card", () => {
    setPhone(false);
    renderAt("/jobs/11");
    expect(screen.getByRole("button", { name: t("cookies:acceptAll") })).toBeInTheDocument();
    expect(document.documentElement.style.getPropertyValue(SHEET_VAR)).toBe("");
  });

  // Audit P1: the collapsed settings panel's switch and save button were the first, hidden,
  // Tab stops of every page; the banner had no name; "הגדרות" had no state; and the analytics
  // switch was on before any consent.
  it("is a named region", () => {
    renderAt("/jobs/11");
    expect(screen.getByRole("region", { name: t("cookies:regionLabel") })).toBeInTheDocument();
  });

  it("keeps the collapsed settings inert until opened, and says so on its button", () => {
    renderAt("/jobs/11");
    const settings = screen.getByRole("button", { name: t("cookies:settings") });
    const panel = document.getElementById(settings.getAttribute("aria-controls") ?? "");
    expect(settings).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("inert");
    expect(panel?.contains(screen.getByRole("switch", { name: t("cookies:analytics.title") }))).toBe(true);

    fireEvent.click(settings);
    expect(settings).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("inert");
  });

  it("opening the settings takes focus to the analytics switch, which sits above the button", () => {
    renderAt("/jobs/11");
    const settings = screen.getByRole("button", { name: t("cookies:settings") });
    expect(document.activeElement).not.toBe(screen.getByRole("switch", { name: t("cookies:analytics.title") }));
    settings.focus();
    fireEvent.click(settings);
    expect(document.activeElement).toBe(screen.getByRole("switch", { name: t("cookies:analytics.title") }));
  });

  it("starts with analytics off, and saving untouched settings refuses it", () => {
    renderAt("/jobs/11");
    fireEvent.click(screen.getByRole("button", { name: t("cookies:settings") }));
    const analytics = screen.getByRole("switch", { name: t("cookies:analytics.title") });
    expect(analytics).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("button", { name: t("cookies:savePreferences") }));
    expect(getConsent()).toEqual({ analytics: false });
  });

  it("saves analytics on when the switch is turned on", () => {
    renderAt("/jobs/11");
    fireEvent.click(screen.getByRole("button", { name: t("cookies:settings") }));
    fireEvent.click(screen.getByRole("switch", { name: t("cookies:analytics.title") }));
    fireEvent.click(screen.getByRole("button", { name: t("cookies:savePreferences") }));
    expect(getConsent()).toEqual({ analytics: true });
  });

  // Code review #1303: the privacy policy (§12) says the choice can be changed at any time, but
  // once the banner closed nothing reopened it. The footer's "הגדרות עוגיות" does.
  it("reopens on its settings with the stored choice, even on an auth page, and gives focus back", () => {
    vi.useFakeTimers();
    saveConsent({ analytics: true });
    renderAt("/login");
    expect(screen.queryByRole("region", { name: t("cookies:regionLabel") })).toBeNull();
    const opener = screen.getByRole("button", { name: "to-jobs" });
    opener.focus();

    act(() => openCookieSettings());
    const analytics = screen.getByRole("switch", { name: t("cookies:analytics.title") });
    expect(analytics).toHaveAttribute("aria-checked", "true");
    expect(document.activeElement).toBe(analytics);

    fireEvent.click(analytics);
    fireEvent.click(screen.getByRole("button", { name: t("cookies:savePreferences") }));
    act(() => vi.advanceTimersByTime(300));
    expect(getConsent()).toEqual({ analytics: false });
    expect(screen.queryByRole("region", { name: t("cookies:regionLabel") })).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
});
