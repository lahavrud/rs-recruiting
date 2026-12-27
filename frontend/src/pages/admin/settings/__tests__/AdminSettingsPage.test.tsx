import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, useLocation } from "react-router-dom";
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

function Where() {
  const { search, hash } = useLocation();
  return <output data-testid="where">{search + hash}</output>;
}

function renderPage(entry = "/admin/settings") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <AdminSettingsPage />
      <Where />
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const tab = (name: string) => screen.getByRole("tab", { name });
const group = (name: string) => screen.getByRole("region", { name });
const openPassword = () => fireEvent.click(screen.getByRole("button", { name: "שינוי סיסמה" }));

describe("AdminSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    mocks.getMyAdminProfile.mockResolvedValue({ email: "admin@rs.co", full_name: null, phone: null });
    mocks.getMfaStatus.mockResolvedValue({ enabled: true, recovery_codes_remaining: 8 });
    mocks.listSessions.mockResolvedValue([]);
  });

  describe("tabs", () => {
    it("opens on the profile tab, with no section index beside the page", async () => {
      renderPage();
      expect(tab("פרופיל")).toHaveAttribute("aria-selected", "true");
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "false");
      expect(screen.getByRole("tabpanel")).toHaveAccessibleName("פרופיל");
      expect(screen.queryByRole("navigation")).toBeNull();
      await screen.findByText("admin@rs.co");
    });

    it("names the tab in the address", async () => {
      renderPage();
      fireEvent.click(tab("אבטחה"));
      expect(where()).toBe("?tab=security");
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tabpanel")).toHaveAccessibleName("אבטחה");
      expect(await screen.findByText("נותרו 8 קודים")).toBeInTheDocument();

      fireEvent.click(tab("פרופיל"));
      expect(where()).toBe("");
      await screen.findByText("admin@rs.co");
    });

    it("opens the tab the address names", async () => {
      renderPage("/admin/settings?tab=security");
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "true");
      await screen.findByText("נותרו 8 קודים");
    });

    it("takes the next tab from the focused one when keys arrive before a re-render", async () => {
      renderPage("/admin/settings?tab=security");
      const security = tab("אבטחה");
      security.focus();
      // Two presses with no re-render in between: right goes back to profile, left returns to security.
      act(() => {
        fireEvent.keyDown(security, { key: "ArrowRight" });
        fireEvent.keyDown(security, { key: "ArrowLeft" });
      });
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "true");
      expect(tab("אבטחה")).toHaveFocus();
      await screen.findByText("נותרו 8 קודים");
    });

    it("falls back to profile for an unknown tab", async () => {
      renderPage("/admin/settings?tab=nope");
      expect(tab("פרופיל")).toHaveAttribute("aria-selected", "true");
      await screen.findByText("admin@rs.co");
    });

    it("moves between tabs with the arrow keys, keeping focus on the tab (RTL: right goes back)", async () => {
      renderPage();
      const profile = tab("פרופיל");
      profile.focus();
      expect(profile).toHaveAttribute("tabindex", "0");
      expect(tab("אבטחה")).toHaveAttribute("tabindex", "-1");

      // The first tab is on the right in Hebrew: left goes on to the next one.
      fireEvent.keyDown(profile, { key: "ArrowLeft" });
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "true");
      expect(tab("אבטחה")).toHaveFocus();
      expect(where()).toBe("?tab=security");

      fireEvent.keyDown(tab("אבטחה"), { key: "ArrowRight" });
      expect(tab("פרופיל")).toHaveFocus();
      fireEvent.keyDown(tab("פרופיל"), { key: "End" });
      expect(tab("אבטחה")).toHaveFocus();
      fireEvent.keyDown(tab("אבטחה"), { key: "Home" });
      expect(tab("פרופיל")).toHaveFocus();
      await screen.findByText("admin@rs.co");
    });
  });

  describe("switching tabs keeps the work in them", () => {
    it("keeps new recovery codes (shown once) when the admin goes to the profile tab and back", async () => {
      mocks.regenerateRecoveryCodes.mockResolvedValue({ recovery_codes: ["aaaaa-bbbbb"] });
      renderPage("/admin/settings?tab=security");
      await screen.findByText("נותרו 8 קודים");
      fireEvent.click(screen.getByRole("button", { name: "יצירת קודים חדשים" }));
      fireEvent.change(document.getElementById("recovery-code") as HTMLElement, { target: { value: "123456" } });
      fireEvent.click(screen.getByRole("button", { name: "יצירה" }));
      expect(await screen.findByText("aaaaa-bbbbb")).toBeInTheDocument();

      fireEvent.click(tab("פרופיל"));
      expect(screen.getByText("aaaaa-bbbbb")).toBeInTheDocument();
      fireEvent.click(tab("אבטחה"));
      expect(screen.getByText("aaaaa-bbbbb")).toBeVisible();
      expect(screen.getByRole("button", { name: "שמרתי" })).toBeVisible();
    });

    it("keeps a half-filled password form and unsaved profile edits, and does not refetch", async () => {
      renderPage();
      await screen.findByText("admin@rs.co");
      fireEvent.change(screen.getByLabelText("שם מלא"), { target: { value: "דנה" } });
      fireEvent.click(tab("אבטחה"));
      openPassword();
      fireEvent.change(screen.getByLabelText("סיסמה חדשה"), { target: { value: "Half-filled" } });

      fireEvent.click(tab("פרופיל"));
      expect(screen.getByLabelText("שם מלא")).toHaveValue("דנה");
      fireEvent.click(tab("אבטחה"));
      expect(screen.getByLabelText("סיסמה חדשה")).toHaveValue("Half-filled");
      expect(mocks.getMyAdminProfile).toHaveBeenCalledTimes(1);
      expect(mocks.getMfaStatus).toHaveBeenCalledTimes(1);
    });
  });

  describe("old section links", () => {
    it.each([
      ["#password", "password"],
      ["#sessions", "sessions"],
      ["#recovery", "recovery"],
    ])("%s opens the security tab and lands on its row", async (hash, id) => {
      renderPage(`/admin/settings${hash}`);
      expect(tab("אבטחה")).toHaveAttribute("aria-selected", "true");
      const row = document.getElementById(id) as HTMLElement;
      await waitFor(() => expect(document.activeElement).toBe(row));
      expect(row.scrollIntoView).toHaveBeenCalled();
      await screen.findByText("נותרו 8 קודים");
    });

    it("#profile opens the profile tab and lands on it", async () => {
      renderPage("/admin/settings#profile");
      expect(tab("פרופיל")).toHaveAttribute("aria-selected", "true");
      await waitFor(() => expect(document.activeElement).toBe(document.getElementById("profile")));
      await screen.findByText("admin@rs.co");
    });

    it("leaves the hash behind once a tab is chosen", async () => {
      renderPage("/admin/settings#password");
      fireEvent.click(tab("פרופיל"));
      expect(where()).toBe("");
      expect(tab("פרופיל")).toHaveAttribute("aria-selected", "true");
      await screen.findByText("admin@rs.co");
    });
  });

  describe("profile", () => {
    it("shows the email as read-only, with the reason", async () => {
      renderPage();
      const profile = await screen.findByRole("region", { name: "פרטים אישיים" });
      expect(within(profile).getByText("admin@rs.co")).toBeInTheDocument();
      expect(within(profile).getByText(/לא ניתן לשנות כאן/)).toBeInTheDocument();
      expect(within(profile).queryByLabelText("דוא״ל התחברות")).toBeNull();
    });

    it("saves only the fields that changed, with one Save that waits for a change", async () => {
      mocks.updateMyAdminProfile.mockResolvedValue({ email: "admin@rs.co", full_name: "דנה לוי", phone: null });
      renderPage();
      await screen.findByText("admin@rs.co");
      const save = screen.getByRole("button", { name: "שמירה" });
      expect(save).toHaveAttribute("aria-disabled", "true");

      fireEvent.change(screen.getByLabelText("שם מלא"), { target: { value: " דנה לוי " } });
      expect(save).not.toHaveAttribute("aria-disabled");
      fireEvent.click(save);

      await waitFor(() => expect(mocks.updateMyAdminProfile).toHaveBeenCalledWith({ full_name: "דנה לוי" }));
      await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הפרטים נשמרו."));
    });

    it("keeps focus on Save after a successful save, where it turns inactive", async () => {
      mocks.updateMyAdminProfile.mockResolvedValue({ email: "admin@rs.co", full_name: "דנה לוי", phone: null });
      renderPage();
      await screen.findByText("admin@rs.co");
      const save = screen.getByRole("button", { name: "שמירה" });
      expect(save).toHaveAttribute("aria-disabled", "true");
      fireEvent.change(screen.getByLabelText("שם מלא"), { target: { value: "דנה לוי" } });
      expect(save).not.toHaveAttribute("aria-disabled");

      save.focus();
      fireEvent.click(save);
      await waitFor(() => expect(toast.success).toHaveBeenCalled());
      await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
      expect(save).toHaveFocus();

      // Inactive means nothing happens, not that it is gone.
      fireEvent.click(save);
      expect(mocks.updateMyAdminProfile).toHaveBeenCalledTimes(1);
    });

    it("refuses a phone that isn't a mobile, before sending", async () => {
      renderPage();
      await screen.findByText("admin@rs.co");
      fireEvent.change(screen.getByLabelText("טלפון נייד"), { target: { value: "03-1234567" } });
      fireEvent.click(screen.getByRole("button", { name: "שמירה" }));

      expect(await screen.findByText(/מספר נייד ישראלי/)).toBeInTheDocument();
      expect(screen.getByLabelText("טלפון נייד")).toHaveAccessibleDescription(/מספר נייד ישראלי/);
      expect(mocks.updateMyAdminProfile).not.toHaveBeenCalled();
    });
  });

  describe("security", () => {
    beforeEach(() => window.history.replaceState(null, "", "/"));

    it("lists the password, two-step verification, recovery codes and devices, as rows", async () => {
      renderPage("/admin/settings?tab=security");
      const signIn = group("כניסה לחשבון");
      expect(within(signIn).getByText("סיסמה")).toBeInTheDocument();
      expect(within(signIn).getByText("אימות דו-שלבי")).toBeInTheDocument();
      expect(await within(signIn).findByText("פעיל")).toBeInTheDocument();
      expect(within(signIn).getByText("קודי שחזור")).toBeInTheDocument();
      expect(group("מכשירים מחוברים")).toBeInTheDocument();
      // Nothing is open until it is asked for.
      expect(screen.queryByLabelText("סיסמה נוכחית")).toBeNull();
    });

    describe("password", () => {
      async function fill(code = "123456") {
        renderPage("/admin/settings?tab=security");
        openPassword();
        fireEvent.change(screen.getByLabelText("סיסמה נוכחית"), { target: { value: "Old-Pass1" } });
        fireEvent.change(screen.getByLabelText("סיסמה חדשה"), { target: { value: "Fresh-Pass1" } });
        fireEvent.change(screen.getByLabelText("אימות הסיסמה החדשה"), { target: { value: "Fresh-Pass1" } });
        fireEvent.change(screen.getByLabelText("קוד נוכחי מהאפליקציה"), { target: { value: code } });
        fireEvent.click(screen.getByRole("button", { name: "החלפת סיסמה" }));
      }

      it("opens inline with focus in the first field, and cancel returns focus to the row's button", async () => {
        renderPage("/admin/settings?tab=security");
        const trigger = screen.getByRole("button", { name: "שינוי סיסמה" });
        openPassword();
        expect(trigger).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByLabelText("סיסמה נוכחית")).toHaveFocus();

        fireEvent.click(screen.getByRole("button", { name: "ביטול" }));
        await waitFor(() => expect(screen.queryByLabelText("סיסמה נוכחית")).toBeNull());
        expect(trigger).toHaveFocus();
      });

      it("sends the passwords with the authenticator code, then closes with focus back on the button", async () => {
        mocks.changeMyPassword.mockResolvedValue(undefined);
        await fill("123 456");
        await waitFor(() =>
          expect(mocks.changeMyPassword).toHaveBeenCalledWith({
            current_password: "Old-Pass1",
            new_password: "Fresh-Pass1",
            mfa_code: "123456",
          }),
        );
        await waitFor(() => expect(toast.success).toHaveBeenCalledWith("הסיסמה הוחלפה. המכשירים האחרים נותקו."));
        await waitFor(() => expect(screen.queryByLabelText("סיסמה נוכחית")).toBeNull());
        expect(screen.getByRole("button", { name: "שינוי סיסמה" })).toHaveFocus();
      });

      it("reads the sessions again after a change, since it ended the other devices", async () => {
        mocks.changeMyPassword.mockResolvedValue(undefined);
        await fill();
        await waitFor(() => expect(mocks.listSessions).toHaveBeenCalledTimes(2));
      });

      it("asks for the current password before sending, keeping the code", async () => {
        renderPage("/admin/settings?tab=security");
        openPassword();
        fireEvent.change(screen.getByLabelText("סיסמה חדשה"), { target: { value: "Fresh-Pass1" } });
        fireEvent.change(screen.getByLabelText("אימות הסיסמה החדשה"), { target: { value: "Fresh-Pass1" } });
        fireEvent.change(screen.getByLabelText("קוד נוכחי מהאפליקציה"), { target: { value: "123456" } });
        fireEvent.click(screen.getByRole("button", { name: "החלפת סיסמה" }));
        expect(await screen.findByText("יש להזין את הסיסמה הנוכחית.")).toBeInTheDocument();
        expect(mocks.changeMyPassword).not.toHaveBeenCalled();
        expect(screen.getByLabelText("קוד נוכחי מהאפליקציה")).toHaveValue("123456");
      });

      it("asks for the code before sending", async () => {
        await fill("");
        expect(await screen.findByText("הקוד בן 6 ספרות.")).toBeInTheDocument();
        expect(mocks.changeMyPassword).not.toHaveBeenCalled();
      });

      it.each([
        ["current_password_incorrect", 401, "הסיסמה הנוכחית שגויה."],
        ["invalid_mfa_code", 401, "הקוד שגוי. נסו שוב עם הקוד הנוכחי."],
      ])("names the field a %s answer is about", async (detail, status, message) => {
        mocks.changeMyPassword.mockRejectedValue(apiError(status, detail));
        await fill();
        expect(await screen.findByText(message)).toBeInTheDocument();
        // A code is good once: the refused one is cleared, and the form stays open.
        expect(screen.getByLabelText("קוד נוכחי מהאפליקציה")).toHaveValue("");
      });

      it("says so on a rate limit", async () => {
        mocks.changeMyPassword.mockRejectedValue(apiError(429, "x"));
        await fill();
        expect((await screen.findByRole("alert")).textContent).toMatch(/יותר מדי ניסיונות/);
      });
    });
  });

  afterEach(() => vi.unstubAllGlobals());
});
