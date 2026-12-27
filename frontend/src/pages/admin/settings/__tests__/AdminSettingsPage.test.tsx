import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import AdminSettingsPage from "@/pages/admin/settings/AdminSettingsPage";

const { mocks, toast } = vi.hoisted(() => ({
  mocks: {
    getMyAdminProfile: vi.fn(),
    updateMyAdminProfile: vi.fn(),
    changeMyPassword: vi.fn(),
    getMfaStatus: vi.fn(),
    regenerateRecoveryCodes: vi.fn(),
    listSessions: vi.fn(),
  },
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/services/adminProfile", () => ({
  getMyAdminProfile: mocks.getMyAdminProfile,
  updateMyAdminProfile: mocks.updateMyAdminProfile,
}));
vi.mock("@/services/auth", () => ({
  changeMyPassword: mocks.changeMyPassword,
  getMfaStatus: mocks.getMfaStatus,
  regenerateRecoveryCodes: mocks.regenerateRecoveryCodes,
  listSessions: mocks.listSessions,
  revokeOtherSessions: vi.fn(),
  revokeSession: vi.fn(),
}));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ logout: vi.fn() }) }));

function apiError(status: number, detail: string): AxiosError {
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { detail },
  });
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/admin/settings"]}>
      <AdminSettingsPage />
    </MemoryRouter>,
  );
}

const card = (name: string) => screen.getByRole("region", { name });

describe("AdminSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState(null, "", "/admin/settings");
    mocks.getMyAdminProfile.mockResolvedValue({ email: "admin@rs.co", full_name: null, phone: null });
    mocks.getMfaStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 8 });
    mocks.listSessions.mockResolvedValue([]);
  });

  it("lists every section in the index, the first one current", async () => {
    renderPage();
    const nav = screen.getByRole("navigation", { name: "חלקי ההגדרות" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["#profile", "#password", "#sessions", "#recovery"]);
    expect(links[0]).toHaveAttribute("aria-current", "location");
    await screen.findByText("admin@rs.co");
  });

  it("goes to a section from the index and names it in the address", async () => {
    renderPage();
    const nav = screen.getByRole("navigation", { name: "חלקי ההגדרות" });
    fireEvent.click(within(nav).getByRole("link", { name: "סיסמה" }));
    expect(within(nav).getByRole("link", { name: "סיסמה" })).toHaveAttribute("aria-current", "location");
    expect(document.getElementById("password")?.scrollIntoView).toHaveBeenCalled();
    expect(window.location.hash).toBe("#password");
    // Focus moves into the section, so the next Tab continues there and not back at the top.
    expect(document.activeElement).toBe(document.getElementById("password"));
    await screen.findByText("admin@rs.co");
  });

  describe("a link to a section (#sessions)", () => {
    let onResize: () => void = () => {};
    beforeEach(() => {
      onResize = () => {};
      vi.stubGlobal(
        "ResizeObserver",
        class {
          constructor(callback: () => void) {
            onResize = callback;
          }
          observe() {}
          disconnect() {
            onResize = () => {};
          }
        },
      );
      window.history.replaceState(null, "", "/admin/settings#sessions");
    });
    afterEach(() => vi.unstubAllGlobals());

    const sessionsScrolls = (el: HTMLElement) =>
      vi.mocked(el.scrollIntoView).mock.contexts.filter((ctx) => ctx === el).length;

    it("follows the section while the cards above it load, then focuses it", async () => {
      let profileLoaded: (value: unknown) => void = () => {};
      mocks.getMyAdminProfile.mockReturnValue(new Promise((resolve) => (profileLoaded = resolve)));
      renderPage();
      const sessions = document.getElementById("sessions") as HTMLElement;
      const before = sessionsScrolls(sessions);
      expect(before).toBeGreaterThanOrEqual(1);

      // Slow data: the profile is still loading, so the page keeps following the section,
      // and scrolling meanwhile doesn't move the index off it.
      onResize();
      expect(sessionsScrolls(sessions)).toBe(before + 1);
      fireEvent.scroll(document);
      const nav = screen.getByRole("navigation", { name: "חלקי ההגדרות" });
      expect(within(nav).getByRole("link", { name: "מכשירים מחוברים" })).toHaveAttribute("aria-current", "location");
      expect(document.activeElement).not.toBe(sessions);

      // Everything loaded: one last scroll, and focus moves into the section (Tab continues there).
      profileLoaded({ email: "admin@rs.co", full_name: null, phone: null });
      await screen.findByText("admin@rs.co");
      await waitFor(() => expect(document.activeElement).toBe(sessions));
      const settled = sessionsScrolls(sessions);
      onResize();
      expect(sessionsScrolls(sessions)).toBe(settled);
    });

    it("lets the reader take over before the cards have loaded", async () => {
      mocks.getMyAdminProfile.mockReturnValue(new Promise(() => {}));
      renderPage();
      const sessions = document.getElementById("sessions") as HTMLElement;

      fireEvent.wheel(window);
      const after = sessionsScrolls(sessions);
      onResize();
      expect(sessionsScrolls(sessions)).toBe(after);
      // The section still takes focus, so a Tab that took over starts inside it.
      expect(document.activeElement).toBe(sessions);
    });
  });

  it("saves only the profile fields that changed", async () => {
    mocks.updateMyAdminProfile.mockResolvedValue({ email: "admin@rs.co", full_name: "דנה לוי", phone: null });
    renderPage();
    await screen.findByText("admin@rs.co");
    const profile = card("פרופיל");
    const save = within(profile).getByRole("button", { name: "שמירה" });
    expect(save).toBeDisabled();

    fireEvent.change(within(profile).getByLabelText("שם מלא"), { target: { value: " דנה לוי " } });
    fireEvent.click(save);

    await waitFor(() => expect(mocks.updateMyAdminProfile).toHaveBeenCalledWith({ full_name: "דנה לוי" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הפרטים נשמרו."));
  });

  it("refuses a phone that isn't a mobile, before sending", async () => {
    renderPage();
    await screen.findByText("admin@rs.co");
    const profile = card("פרופיל");
    fireEvent.change(within(profile).getByLabelText("טלפון נייד"), { target: { value: "03-1234567" } });
    fireEvent.click(within(profile).getByRole("button", { name: "שמירה" }));

    expect(await within(profile).findByText(/מספר נייד ישראלי/)).toBeInTheDocument();
    expect(mocks.updateMyAdminProfile).not.toHaveBeenCalled();
  });

  describe("password", () => {
    function fill(code = "123456") {
      const password = card("סיסמה");
      fireEvent.change(within(password).getByLabelText("סיסמה נוכחית"), { target: { value: "Old-Pass1" } });
      fireEvent.change(within(password).getByLabelText("סיסמה חדשה"), { target: { value: "Fresh-Pass1" } });
      fireEvent.change(within(password).getByLabelText("אימות הסיסמה החדשה"), { target: { value: "Fresh-Pass1" } });
      fireEvent.change(within(password).getByLabelText("קוד נוכחי מהאפליקציה"), { target: { value: code } });
      fireEvent.click(within(password).getByRole("button", { name: "החלפת סיסמה" }));
      return password;
    }

    it("sends the passwords with the authenticator code", async () => {
      mocks.changeMyPassword.mockResolvedValue(undefined);
      renderPage();
      fill("123 456");
      await waitFor(() =>
        expect(mocks.changeMyPassword).toHaveBeenCalledWith({
          current_password: "Old-Pass1",
          new_password: "Fresh-Pass1",
          mfa_code: "123456",
        }),
      );
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הסיסמה הוחלפה. המכשירים האחרים נותקו."));
    });

    it("reads the sessions again after a change, since it ended the other devices", async () => {
      mocks.changeMyPassword.mockResolvedValue(undefined);
      renderPage();
      await waitFor(() => expect(mocks.listSessions).toHaveBeenCalledTimes(1));
      fill();
      await waitFor(() => expect(mocks.listSessions).toHaveBeenCalledTimes(2));
    });

    it("asks for the current password before sending", async () => {
      renderPage();
      const password = card("סיסמה");
      fireEvent.change(within(password).getByLabelText("סיסמה חדשה"), { target: { value: "Fresh-Pass1" } });
      fireEvent.change(within(password).getByLabelText("אימות הסיסמה החדשה"), { target: { value: "Fresh-Pass1" } });
      fireEvent.change(within(password).getByLabelText("קוד נוכחי מהאפליקציה"), { target: { value: "123456" } });
      fireEvent.click(within(password).getByRole("button", { name: "החלפת סיסמה" }));
      expect(await within(password).findByText("יש להזין את הסיסמה הנוכחית.")).toBeInTheDocument();
      expect(mocks.changeMyPassword).not.toHaveBeenCalled();
      // The code is kept: nothing was sent, so it was not spent.
      expect(within(password).getByLabelText("קוד נוכחי מהאפליקציה")).toHaveValue("123456");
    });

    it("asks for the code before sending", async () => {
      renderPage();
      const password = fill("");
      expect(await within(password).findByText("הקוד בן 6 ספרות.")).toBeInTheDocument();
      expect(mocks.changeMyPassword).not.toHaveBeenCalled();
    });

    it.each([
      ["current_password_incorrect", 401, "הסיסמה הנוכחית שגויה."],
      ["invalid_mfa_code", 401, "הקוד שגוי. נסו שוב עם הקוד הנוכחי."],
    ])("names the field a %s answer is about", async (detail, status, message) => {
      mocks.changeMyPassword.mockRejectedValue(apiError(status, detail));
      renderPage();
      const password = fill();
      expect(await within(password).findByText(message)).toBeInTheDocument();
      // A code is good once: the refused one is cleared.
      expect(within(password).getByLabelText("קוד נוכחי מהאפליקציה")).toHaveValue("");
    });
  });
});
