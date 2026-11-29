import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { vi } from "vitest";

import "@/i18n";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";
import MfaCodeStep from "@/pages/components/MfaCodeStep";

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

function renderStep(completeMfaLogin: AuthContextType["completeMfaLogin"]) {
  const onDone = vi.fn();
  const onRestart = vi.fn();
  const ctx = {
    user: null,
    isAuthenticated: false,
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    completeMfaLogin,
    refreshUserFromToken: vi.fn(),
    logout: vi.fn(),
  } as AuthContextType;
  render(
    <AuthContext.Provider value={ctx}>
      <MfaCodeStep
        mfaToken="challenge"
        email="admin@example.com"
        onDone={onDone}
        onRestart={onRestart}
      />
    </AuthContext.Provider>,
  );
  return { onDone, onRestart };
}

function submit(value: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  fireEvent.submit(screen.getByRole("textbox").closest("form")!);
}

describe("MfaCodeStep", () => {
  it("sends the code and finishes the login", async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    const { onDone } = renderStep(complete);

    submit("123456");

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(complete).toHaveBeenCalledWith("challenge", { code: "123456" });
  });

  it("sends one request when Enter is pressed again mid-submit", async () => {
    let finish: () => void = () => {};
    const complete = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const { onDone } = renderStep(complete);

    submit("123456");
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    finish();

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("keeps all six digits of a code pasted with a space", () => {
    renderStep(vi.fn());

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "123 456" } });

    expect(screen.getByRole("textbox")).toHaveValue("123456");
  });

  it("enables the submit button only for a full code", () => {
    renderStep(vi.fn());
    const button = screen.getByRole("button", { name: /אימות והתחברות/ });

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "12345" } });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "123456" } });
    expect(button).toBeEnabled();
  });

  it("shows which account is signing in", () => {
    renderStep(vi.fn());
    expect(screen.getByText("admin@example.com")).toBeDefined();
  });

  it("sends a recovery code after switching modes", async () => {
    const complete = vi.fn().mockResolvedValue(undefined);
    renderStep(complete);

    fireEvent.click(screen.getByRole("button", { name: /קוד שחזור/ }));
    submit("abcde-fghjk");

    await waitFor(() =>
      expect(complete).toHaveBeenCalledWith("challenge", {
        recovery_code: "abcde-fghjk",
      }),
    );
  });

  it("shows a Hebrew error for a wrong code and stays on the step", async () => {
    const complete = vi.fn().mockRejectedValue(apiError(401, "invalid_mfa_code"));
    const { onDone, onRestart } = renderStep(complete);

    submit("000000");

    expect((await screen.findByRole("alert")).textContent).toMatch(/הקוד שגוי/);
    expect(onDone).not.toHaveBeenCalled();
    expect(onRestart).not.toHaveBeenCalled();
  });

  it("treats a malformed code (422) as a wrong code", async () => {
    const complete = vi.fn().mockRejectedValue(apiError(422, "x"));
    renderStep(complete);

    submit("123456");

    expect(await screen.findByText(/הקוד שגוי/)).toBeDefined();
  });

  // A server outage at the code step must never read as a wrong code
  // (2026-11-29: the password step told users their password was wrong
  // while the API was down).
  it.each([500, 502, 503, 504])( // eslint-disable-line no-magic-numbers
    "doesn't call a %s a wrong code and stays on the step",
    async (status) => {
      const complete = vi.fn().mockRejectedValue(apiError(status, "server_error"));
      const { onDone, onRestart } = renderStep(complete);

      submit("123456");

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).not.toMatch(/הקוד שגוי/);
      expect(onDone).not.toHaveBeenCalled();
      expect(onRestart).not.toHaveBeenCalled();
    },
  );

  it("goes back to the password step when the challenge expired", async () => {
    const complete = vi.fn().mockRejectedValue(apiError(401, "mfa_challenge_expired"));
    const { onRestart } = renderStep(complete);

    submit("123456");

    await waitFor(() => expect(onRestart).toHaveBeenCalledWith("expired"));
  });

  it("sends a locked account back to the password step with the time left", async () => {
    const complete = vi
      .fn()
      .mockRejectedValue(apiError(429, "mfa_locked", { "retry-after": "300" }));
    const { onRestart } = renderStep(complete);
    const lockMinutes = 5; // Retry-After 300 s

    submit("123456");

    await waitFor(() => expect(onRestart).toHaveBeenCalledWith("locked", lockMinutes));
  });

  it("shows the generic throttle message for a plain 429", async () => {
    const complete = vi.fn().mockRejectedValue(apiError(429, "account_locked"));
    const { onRestart } = renderStep(complete);

    submit("123456");

    expect(await screen.findByText(/יותר מדי ניסיונות התחברות/)).toBeDefined();
    expect(onRestart).not.toHaveBeenCalled();
  });

  it("lets the user go back to the password step", () => {
    const { onRestart } = renderStep(vi.fn());

    fireEvent.click(screen.getByRole("button", { name: /חזרה להתחברות/ }));

    expect(onRestart).toHaveBeenCalledWith("cancel");
  });
});
