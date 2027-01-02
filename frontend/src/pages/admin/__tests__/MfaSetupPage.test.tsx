import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";

import "@/i18n";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import MfaSetupPage from "@/pages/admin/MfaSetupPage";

const { mockStart, mockConfirm } = vi.hoisted(() => ({
  mockStart: vi.fn(),
  mockConfirm: vi.fn(),
}));
vi.mock("@/services/auth", () => ({
  startMfaEnrolment: mockStart,
  confirmMfaEnrolment: mockConfirm,
}));
// jsdom has no canvas: the QR image itself is not under test.
vi.mock("qrcode", () => ({
  default: { toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,AAAA") },
}));

const CODES = ["aaaaa-bbbbb", "ccccc-ddddd"];

function apiError(status: number, detail: string): AxiosError {
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { detail },
  });
}

async function confirmWith(value: string) {
  await screen.findByTestId("mfa-secret");
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: /הפעלת אימות/ }));
}

/**
 * The codes step, fully armed. The page holds Back and warns on tab close from
 * an effect that runs after the codes render; on a slow runner React runs it in
 * a later task, so the codes can be on screen before the listeners exist (CI
 * flaked this way). The heading's focus is set in the same effect flush, so
 * once it has focus the listeners are attached.
 */
async function codesArmed() {
  await screen.findByTestId("recovery-codes");
  await waitFor(() =>
    expect(screen.getByRole("heading", { name: /שמרו את קודי השחזור/ })).toHaveFocus(),
  );
}

function renderPage(withRoutes = false) {
  const refreshUserFromToken = vi.fn();
  const logout = vi.fn();
  const ctx = {
    user: null,
    isAuthenticated: true,
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    completeMfaLogin: vi.fn(),
    refreshUserFromToken,
    logout,
  } as AuthContextType;
  render(
    <MemoryRouter initialEntries={withRoutes ? ["/admin/mfa-setup"] : undefined}>
      <AuthContext.Provider value={ctx}>
        {withRoutes ? (
          <Routes>
            <Route path="/admin/mfa-setup" element={<MfaSetupPage />} />
            <Route path="/admin" element={<p>admin home</p>} />
          </Routes>
        ) : (
          <MfaSetupPage />
        )}
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  return { refreshUserFromToken, logout };
}

describe("MfaSetupPage", () => {
  beforeEach(() => {
    mockStart.mockReset().mockResolvedValue({
      secret: "JBSWY3DPEHPK3PXP",
      otpauth_uri: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP",
    });
    mockConfirm.mockReset().mockResolvedValue({
      recovery_codes: CODES,
      access_token: "t",
      token_type: "bearer",
    });
  });

  it("shows the manual key, confirms the code, then shows recovery codes once", async () => {
    const { refreshUserFromToken } = renderPage();

    // Grouped in fours for typing by hand.
    expect(await screen.findByTestId("mfa-secret")).toHaveTextContent(
      "JBSW Y3DP EHPK 3PXP",
    );
    expect(mockStart).toHaveBeenCalledTimes(1);

    await confirmWith("123 456");

    const list = await screen.findByTestId("recovery-codes");
    expect(list).toHaveTextContent("aaaaa-bbbbb");
    expect(mockConfirm).toHaveBeenCalledWith("123456");
    // MFA is on at once: leaving now can't bounce back here and lose the codes.
    expect(refreshUserFromToken).toHaveBeenCalledTimes(1);

    // Continue stays unavailable (focusable, aria-disabled) until the codes are acknowledged as saved.
    const proceed = screen.getByRole("button", { name: /המשך/ });
    expect(proceed).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(proceed);
    expect(screen.getByTestId("recovery-codes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(proceed).not.toHaveAttribute("aria-disabled");
  });

  it("continues to the admin home once the codes are saved", async () => {
    renderPage(true);
    await confirmWith("123456");
    await screen.findByTestId("recovery-codes");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: /המשך/ }));
    expect(await screen.findByText("admin home")).toBeDefined();
  });

  it("warns before the tab closes until the codes are saved", async () => {
    renderPage();
    await confirmWith("123456");
    await codesArmed();

    const unsaved = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unsaved);
    expect(unsaved.defaultPrevented).toBe(true);

    fireEvent.click(screen.getByRole("checkbox"));
    const saved = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(saved);
    expect(saved.defaultPrevented).toBe(false);
  });

  it("offers logout while setting up, but not while the codes are unsaved", async () => {
    const { logout } = renderPage();
    await screen.findByTestId("mfa-secret");

    fireEvent.click(screen.getByRole("button", { name: "התנתקות" }));
    expect(logout).toHaveBeenCalled();

    await confirmWith("123456");
    await screen.findByTestId("recovery-codes");
    expect(screen.queryByRole("button", { name: "התנתקות" })).toBeNull();
  });

  it("holds Back on the page until the codes are saved", async () => {
    renderPage();
    await confirmWith("123456");
    await codesArmed();

    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });

    expect(screen.getByTestId("recovery-codes")).toBeDefined();
    expect((await screen.findByRole("alert")).textContent).toMatch(/עוד לא סימנתם/);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the scan step with a wrong code's error under the field, and focuses the field", async () => {
    mockConfirm.mockRejectedValue(apiError(401, "invalid_mfa_code"));
    renderPage();

    await confirmWith("000000");

    const field = screen.getByRole("textbox", { name: "קוד אימות" });
    await waitFor(() => expect(field).toHaveAccessibleDescription(/הקוד שגוי/));
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByTestId("recovery-codes")).toBeNull();

    // Typing the next code clears the old refusal.
    fireEvent.change(field, { target: { value: "1" } });
    expect(field).not.toHaveAttribute("aria-invalid");
  });

  it("doesn't send a code that isn't whole, from the button or from Enter", async () => {
    renderPage();
    await screen.findByTestId("mfa-secret");
    const field = screen.getByRole("textbox", { name: "קוד אימות" });
    fireEvent.change(field, { target: { value: "123" } });
    const submit = screen.getByRole("button", { name: /הפעלת אימות/ });
    expect(submit).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(submit);
    fireEvent.submit(field.closest("form")!);
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it("does not blame the code for other failures", async () => {
    mockConfirm.mockRejectedValue(new Error("network"));
    renderPage();

    await confirmWith("000000");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/לא הצלחנו להפעיל/);
    // Focus moves to the failure, not to <body>.
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it("explains the hourly limit on a 429", async () => {
    mockConfirm.mockRejectedValue(apiError(429, "rate_limited"));
    renderPage();

    await confirmWith("000000");

    expect(await screen.findByText(/יותר מדי ניסיונות/)).toBeDefined();
  });

  it("shows an error with a retry when enrolment can't start", async () => {
    mockStart.mockRejectedValue(new Error("down"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("לא הצלחנו להתחיל את ההגדרה.");
    expect(screen.getByRole("button", { name: "נסו שוב" })).toBeInTheDocument();
  });
});
