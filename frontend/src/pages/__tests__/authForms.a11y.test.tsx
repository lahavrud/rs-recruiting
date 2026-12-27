/**
 * Accessibility audit F5: register and forgot-password painted their errors
 * as red text with no link to the field, no announcement, and focus left on
 * the submit button. A refused submit now focuses the first invalid field,
 * which is described by its error; a refusal the server pins on a field
 * (the email already registered, a field its validation rejected) shows
 * under that field instead of a generic banner.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import LoginPage from "@/pages/LoginPage";
import RegisterCandidatePage from "@/pages/RegisterCandidatePage";
import RegisterPage from "@/pages/RegisterPage";

const { mockRegisterCandidate, mockReset, mockLogin } = vi.hoisted(() => ({
  mockRegisterCandidate: vi.fn(),
  mockReset: vi.fn(),
  mockLogin: vi.fn(),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    login: mockLogin,
    isAuthenticated: false,
    isInitializing: false,
    user: null,
  }),
}));
vi.mock("@/services/auth", () => ({
  registerCandidate: mockRegisterCandidate,
  requestPasswordReset: mockReset,
  resendCandidateActivation: vi.fn(),
  register: vi.fn(),
  getInviteMetadata: vi.fn(async () => ({ email: null })),
}));

const t = (key: string) => i18n.t(key);

function httpError(status: number, detail: unknown): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: { detail },
  });
}

function renderAt(path: string, element: React.ReactElement) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={path.split("?")[0]} element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  mockRegisterCandidate.mockReset();
  mockReset.mockReset();
  mockLogin.mockReset();
});

describe("ForgotPasswordPage", () => {
  it("focuses the email field on an empty submit, described by its error", async () => {
    renderAt("/forgot-password", <ForgotPasswordPage />);
    fireEvent.click(screen.getByRole("button", { name: t("auth:forgotPassword.submitText") }));

    const email = screen.getByRole("textbox", { name: t("auth:forgotPassword.emailLabel") });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toBeInvalid();
    expect(email).toHaveAccessibleDescription(t("auth:forgotPassword.validation.emailRequired"));
    expect(document.getElementById("email-error")).toHaveAttribute("aria-live", "polite");
    expect(mockReset).not.toHaveBeenCalled();
  });

  it("announces a server failure as an alert", async () => {
    mockReset.mockRejectedValueOnce(httpError(429, "rate limited"));
    renderAt("/forgot-password", <ForgotPasswordPage />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "dana@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: t("auth:forgotPassword.submitText") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("auth:forgotPassword.errors.tooManyAttempts"),
    );
  });
});

describe("LoginPage", () => {
  it("focuses a field the custom check refuses, described by its error", async () => {
    renderAt("/login", <LoginPage />);
    fireEvent.change(screen.getByLabelText(t("auth:login.emailLabel")), {
      target: { value: "dana@example.com" },
    });
    const password = screen.getByLabelText(t("auth:login.passwordLabel"));
    fireEvent.change(password, { target: { value: "short" } });
    fireEvent.submit(password.closest("form")!);

    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toBeInvalid();
    expect(password).toHaveAccessibleDescription(t("auth:login.validation.passwordMin"));
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it("turns off the browser's own check, so the Hebrew errors and the focus run", () => {
    renderAt("/login", <LoginPage />);
    const form = screen.getByLabelText(t("auth:login.emailLabel")).closest("form")!;
    expect(form).toHaveAttribute("novalidate");
  });

  it("focuses the alert after a refused sign-in, which names no field", async () => {
    mockLogin.mockRejectedValueOnce(httpError(401, "invalid_credentials"));
    renderAt("/login", <LoginPage />);
    fireEvent.change(screen.getByLabelText(t("auth:login.emailLabel")), {
      target: { value: "dana@example.com" },
    });
    const password = screen.getByLabelText(t("auth:login.passwordLabel"));
    fireEvent.change(password, { target: { value: "long-enough-1" } });
    fireEvent.submit(password.closest("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t("auth:login.errors.loginFailed"));
    await waitFor(() => expect(alert).toHaveFocus());
  });
});

describe("RegisterCandidatePage", () => {
  const submit = () =>
    fireEvent.click(screen.getByRole("button", { name: t("auth:register.submitText") }));

  function fillValid() {
    fireEvent.change(screen.getByRole("textbox", { name: t("auth:registerCandidate.fullNameLabel") }), {
      target: { value: "דנה כהן" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: t("auth:register.emailLabel") }), {
      target: { value: "dana@example.com" },
    });
    for (const label of [t("auth:register.passwordLabel"), t("auth:register.confirmLabel")]) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: "Strong-Pass-1" } });
    }
    fireEvent.click(screen.getByRole("checkbox", { name: t("auth:register.termsCheckboxLabel") }));
    fireEvent.click(screen.getByRole("checkbox", { name: t("auth:register.privacyCheckboxLabel") }));
  }

  it("focuses the first invalid field on an empty submit; every error is linked", async () => {
    renderAt("/register-candidate", <RegisterCandidatePage />);
    submit();

    const fullName = screen.getByRole("textbox", { name: t("auth:registerCandidate.fullNameLabel") });
    await waitFor(() => expect(fullName).toHaveFocus());
    expect(fullName).toHaveAccessibleDescription(
      t("auth:registerCandidate.validation.fullNameRequired"),
    );
    const terms = screen.getByRole("checkbox", { name: t("auth:register.termsCheckboxLabel") });
    expect(terms).toBeInvalid();
    expect(terms).toHaveAccessibleDescription(t("auth:register.validation.termsRequired"));
  });

  it("puts 'email already registered' under the email field and focuses it", async () => {
    mockRegisterCandidate.mockRejectedValueOnce(httpError(409, "email_exists"));
    renderAt("/register-candidate", <RegisterCandidatePage />);
    fillValid();
    submit();

    const email = screen.getByRole("textbox", { name: t("auth:register.emailLabel") });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription(t("auth:registerCandidate.errors.emailExists"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts a field the server's validation refused under that field", async () => {
    mockRegisterCandidate.mockRejectedValueOnce(
      httpError(422, [{ loc: ["body", "password"], msg: "weak", type: "value_error" }]),
    );
    renderAt("/register-candidate", <RegisterCandidatePage />);
    fillValid();
    submit();

    const password = screen.getByLabelText(t("auth:register.passwordLabel"));
    await waitFor(() => expect(password).toHaveFocus());
    expect(password).toHaveAccessibleDescription(
      t("auth:registerCandidate.validation.passwordComplexity"),
    );
  });

  it("keeps a failure that pins on no field as an alert", async () => {
    mockRegisterCandidate.mockRejectedValueOnce(httpError(429, "slow down"));
    renderAt("/register-candidate", <RegisterCandidatePage />);
    fillValid();
    submit();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("auth:registerCandidate.errors.tooManyAttempts"),
    );
  });
});

describe("RegisterPage (company)", () => {
  it("focuses the first invalid field of step 1 on 'next'", async () => {
    renderAt("/register?token=abc", <RegisterPage />);
    const next = await screen.findByRole("button", { name: new RegExp(t("auth:register.nextStep")) });
    fireEvent.click(next);

    const companyName = screen.getByRole("textbox", {
      name: `${t("auth:register.companyName")} *`,
    });
    await waitFor(() => expect(companyName).toHaveFocus());
    expect(companyName).toHaveAccessibleDescription(
      t("auth:register.validation.companyNameRequired"),
    );
  });

  it("moves focus to the new step's heading on 'next' and 'back'", async () => {
    renderAt("/register?token=abc", <RegisterPage />);
    const next = await screen.findByRole("button", { name: new RegExp(t("auth:register.nextStep")) });
    const values: Record<string, string> = {
      companyName: "אקמה בע״מ",
      companyId: "123456789",
      address: "הרצל 1, תל אביב",
      contactFirstName: "דנה",
      contactLastName: "כהן",
      contactMobilePhone: "0501234567",
      email: "dana@example.com",
      password: "Strong-Pass-1",
      confirm: "Strong-Pass-1",
    };
    for (const [name, value] of Object.entries(values)) {
      fireEvent.change(document.querySelector(`input[name="${name}"]`)!, { target: { value } });
    }
    fireEvent.change(document.querySelector('input[name="logo"]')!, {
      target: { files: [new File(["png"], "logo.png", { type: "image/png" })] },
    });
    fireEvent.click(next);

    const agreements = await screen.findByRole("heading", {
      level: 2,
      name: t("auth:register.agreementSection"),
    });
    await waitFor(() => expect(agreements).toHaveFocus());

    fireEvent.click(screen.getByRole("button", { name: new RegExp(t("auth:register.backStep")) }));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { level: 2, name: t("auth:register.companySection") }),
      ).toHaveFocus(),
    );
  });
});
