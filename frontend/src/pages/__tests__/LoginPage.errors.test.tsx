/**
 * 2026-11-29 incident: while the web task stalled, CloudFront returned
 * 502/503/504 and the login page told users their password was wrong.
 * A server outage must never read as bad credentials.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import LoginPage from "@/pages/LoginPage";

const { mockLogin } = vi.hoisted(() => ({ mockLogin: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ login: mockLogin, isAuthenticated: false, isInitializing: false }),
}));

function httpError(status: number, detail?: string): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("request failed", "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: detail ? { detail } : "<html>gateway error</html>",
  });
}

async function submitWith(error: unknown) {
  mockLogin.mockRejectedValueOnce(error);
  render(
    <MemoryRouter initialEntries={["/login"]}>
      <LoginPage />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(i18n.t("auth:login.emailLabel")), {
    target: { value: "dana@example.com" },
  });
  fireEvent.change(screen.getByLabelText(i18n.t("auth:login.passwordLabel")), {
    target: { value: "Correct-Horse-1" },
  });
  fireEvent.submit(screen.getByLabelText(i18n.t("auth:login.emailLabel")).closest("form")!);
}

const GATEWAY_STATUSES = [502, 503, 504]; // eslint-disable-line no-magic-numbers -- the statuses under test

const WRONG_PASSWORD = () => i18n.t("auth:login.errors.loginFailed");
const UNAVAILABLE = () => i18n.t("common:errors.serviceUnavailable");

describe("LoginPage error messages", () => {
  beforeEach(() => mockLogin.mockReset());

  it.each(GATEWAY_STATUSES)("shows 'service unavailable' for %s, not 'wrong password'", async (status) => {
    await submitWith(httpError(status));
    expect(await screen.findByText(UNAVAILABLE())).toBeInTheDocument();
    expect(screen.queryByText(WRONG_PASSWORD())).not.toBeInTheDocument();
  });

  it("shows the generic error for a 500, not 'wrong password'", async () => {
    await submitWith(httpError(500));
    expect(await screen.findByText(i18n.t("common:genericError"))).toBeInTheDocument();
    expect(screen.queryByText(WRONG_PASSWORD())).not.toBeInTheDocument();
  });

  it("still shows 'wrong email or password' for a plain 401", async () => {
    await submitWith(httpError(401, "invalid_credentials"));
    expect(await screen.findByText(WRONG_PASSWORD())).toBeInTheDocument();
  });
});
