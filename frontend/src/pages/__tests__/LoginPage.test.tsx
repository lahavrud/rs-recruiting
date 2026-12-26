import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { vi } from "vitest";

import "@/i18n";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import LoginPage from "@/pages/LoginPage";

function apiError(
  status: number,
  detail: string,
  headers: Record<string, string> = {},
): AxiosError {
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers: new AxiosHeaders() },
    data: { detail },
  });
}

/** Shows where the redirect landed, query string included. */
function Landed() {
  const { pathname, search } = useLocation();
  return <p>{`landed ${pathname}${search}`}</p>;
}

function renderLogin(
  overrides: Partial<AuthContextType>,
  entry: string | { pathname: string; state: unknown } = "/login",
) {
  const ctx = {
    user: null,
    isAuthenticated: false,
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    completeMfaLogin: vi.fn(),
    refreshUserFromToken: vi.fn(),
    logout: vi.fn(),
    ...overrides,
  } as AuthContextType;
  render(
    <MemoryRouter initialEntries={[entry]}>
      <AuthContext.Provider value={ctx}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<p>dashboard</p>} />
          <Route path="/admin" element={<p>admin home</p>} />
          <Route path="/admin/jobs/:id" element={<p>job page</p>} />
          <Route path="/admin/companies" element={<Landed />} />
        </Routes>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

function submitPassword() {
  fireEvent.change(screen.getByLabelText("כתובת אימייל"), {
    target: { value: "admin@example.com" },
  });
  fireEvent.change(screen.getByLabelText("סיסמה"), {
    target: { value: "CorrectHorse1!" },
  });
  fireEvent.submit(screen.getByLabelText("סיסמה").closest("form")!);
}

function submitCode() {
  fireEvent.change(screen.getByLabelText("קוד אימות"), { target: { value: "123456" } });
  fireEvent.submit(screen.getByLabelText("קוד אימות").closest("form")!);
}

describe("LoginPage with MFA", () => {
  it("asks for the code after the password, without reset or signup links", async () => {
    const completeMfaLogin = vi.fn().mockResolvedValue(undefined);
    renderLogin({ login: vi.fn().mockResolvedValue({ mfaToken: "challenge" }), completeMfaLogin });

    expect(screen.getByText("שכחת סיסמה?")).toBeDefined();
    submitPassword();

    expect(await screen.findByLabelText("קוד אימות")).toBeDefined();
    expect(screen.queryByText("שכחת סיסמה?")).toBeNull();
    expect(screen.getByText("admin@example.com")).toBeDefined();

    submitCode();
    // Straight to the admin home, not through /dashboard's redirect.
    expect(await screen.findByText("admin home")).toBeDefined();
    expect(completeMfaLogin).toHaveBeenCalledWith("challenge", { code: "123456" });
  });

  it("keeps an emailed deep link through the code step", async () => {
    renderLogin(
      { login: vi.fn().mockResolvedValue({ mfaToken: "challenge" }), completeMfaLogin: vi.fn().mockResolvedValue(undefined) },
      "/login?redirect=%2Fadmin%2Fjobs%2F5%3Fstage%3Dnew",
    );
    submitPassword();
    await screen.findByLabelText("קוד אימות");
    submitCode();
    expect(await screen.findByText("job page")).toBeDefined();
  });

  it("keeps the redirect's query string: the registration email opens the pending tab", async () => {
    renderLogin(
      { login: vi.fn().mockResolvedValue({ mfaToken: "challenge" }), completeMfaLogin: vi.fn().mockResolvedValue(undefined) },
      "/login?redirect=%2Fadmin%2Fcompanies%3Fview%3Dpending",
    );
    submitPassword();
    await screen.findByLabelText("קוד אימות");
    submitCode();
    expect(await screen.findByText("landed /admin/companies?view=pending")).toBeDefined();
  });

  it("keeps the query string a route guard sent along", async () => {
    renderLogin(
      { login: vi.fn().mockResolvedValue(undefined) },
      { pathname: "/login", state: { from: "/admin/companies?view=pending" } },
    );
    submitPassword();
    expect(await screen.findByText("landed /admin/companies?view=pending")).toBeDefined();
  });

  it("ignores an off-site redirect, query string or not", async () => {
    renderLogin(
      { login: vi.fn().mockResolvedValue(undefined) },
      "/login?redirect=%2F%2Fevil.com%2Fadmin%2Fcompanies%3Fview%3Dpending",
    );
    submitPassword();
    expect(await screen.findByText("dashboard")).toBeDefined();
  });

  it("sends a signed-in admin to the admin home", async () => {
    renderLogin({ isAuthenticated: true, user: { role: "ADMIN" } as AuthContextType["user"] });
    expect(await screen.findByText("admin home")).toBeDefined();
  });

  it("returns to the password step with the lock time", async () => {
    renderLogin({
      login: vi.fn().mockResolvedValue({ mfaToken: "challenge" }),
      completeMfaLogin: vi
        .fn()
        .mockRejectedValue(apiError(429, "mfa_locked", { "retry-after": "600" })),
    });
    submitPassword();
    await screen.findByLabelText("קוד אימות");

    submitCode();

    expect((await screen.findByRole("alert")).textContent).toMatch(/נעולה ל-10 דקות/);
    expect(screen.getByLabelText("סיסמה")).toHaveValue("");
    await waitFor(() => expect(screen.getByLabelText("סיסמה")).toHaveFocus());
    expect(screen.getByText("שכחת סיסמה?")).toBeDefined();
  });

  it("returns to the password step when the challenge expired", async () => {
    renderLogin({
      login: vi.fn().mockResolvedValue({ mfaToken: "challenge" }),
      completeMfaLogin: vi.fn().mockRejectedValue(apiError(401, "mfa_challenge_expired")),
    });
    submitPassword();
    await screen.findByLabelText("קוד אימות");

    submitCode();

    expect(await screen.findByText(/תם הזמן לאימות/)).toBeDefined();
  });

  it("gives the wait time for a throttled password login", async () => {
    renderLogin({
      login: vi.fn().mockRejectedValue(apiError(429, "account_locked", { "retry-after": "120" })),
    });

    submitPassword();

    await waitFor(() => expect(screen.getByText(/בעוד שתי דקות/)).toBeDefined());
  });
});
