/**
 * A guest whose address already has a candidate account was refused (409
 * `email_already_registered`) with a red line under step 1's email field and
 * no way in: logging in from the header lost the job, and nothing said
 * "forgot your password?". Now a page offers the sign-in, which returns to
 * this job's form with the address typed in, and a password reset.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import LoginPage from "@/pages/LoginPage";
import ApplicationPage from "@/pages/public/ApplicationPage";
import { UserRole } from "@/types/enums";
import type { JobPublicRead } from "@/types/jobs";
import { clearAuthPrefillEmail, peekAuthPrefillEmail } from "@/utils/authPrefill";

const { mockSubmit, auth } = vi.hoisted(() => ({
  mockSubmit: vi.fn(),
  auth: {
    user: null as { role: string; email: string } | null,
    isAuthenticated: false,
    isInitializing: false,
    login: vi.fn(),
  },
}));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => auth }));
vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/candidate", () => ({ getMe: vi.fn(async () => null) }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(
    async () =>
      ({
        id: 11,
        title: "מנהל פעילות",
        location: "ירושלים",
        my_application: null,
      }) as JobPublicRead,
  ),
  submitApplication: mockSubmit,
}));

const t = (key: string) => i18n.t(key);

function conflict(detail: object) {
  return Object.assign(new Error("409"), {
    isAxiosError: true,
    response: { status: 409, data: { detail } },
  });
}

function Where() {
  const { pathname, search, state } = useLocation();
  return (
    <p data-testid="where" data-state={JSON.stringify(state ?? null)}>
      {`${pathname}${search}`}
    </p>
  );
}

/**
 * Router state is history.state, which GA4's history listener pushes into
 * window.dataLayer (review of #1340): the address must never ride there.
 */
function expectNoAddressInRouterState() {
  expect(screen.getByTestId("where").dataset.state ?? "").not.toMatch(/example\.com/i);
}

async function applyAndSubmit(email = "Dana@example.com") {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/jobs/11/apply"]}>
        <Where />
        <Routes>
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
  fireEvent.change(await screen.findByLabelText(/שם מלא/), {
    target: { value: "דנה כהן" },
  });
  fireEvent.change(document.getElementById("email")!, { target: { value: email } });
  fireEvent.change(document.getElementById("phone")!, {
    target: { value: "0501234567" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }),
  );
  const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>("input[type=file]");
    if (!el) throw new Error("no file input yet");
    return el;
  });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(
    screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }),
  );
  await screen.findByRole("button", { name: t("publicJobs:application.submitText") });
  for (const box of screen.queryAllByRole("checkbox")) fireEvent.click(box);
  const claim = screen.queryByRole("checkbox", {
    name: t("publicJobs:application.claim.toggle"),
  });
  if (claim && (claim as HTMLInputElement).checked) fireEvent.click(claim);
  fireEvent.click(
    screen.getByRole("button", { name: t("publicJobs:application.submitText") }),
  );
}

describe("a guest whose address already has an account (409 email_already_registered)", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    mockSubmit.mockRejectedValueOnce(
      conflict({ error_code: "email_already_registered" }),
    );
    auth.login.mockReset();
    auth.user = null;
    auth.isAuthenticated = false;
    clearAuthPrefillEmail();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("gets a page in place of the form, its heading focused, naming the address", async () => {
    await applyAndSubmit();

    const heading = await screen.findByRole("heading", {
      level: 1,
      name: t("publicJobs:accountExists.title"),
    });
    await waitFor(() => expect(heading).toHaveFocus());
    const address = screen.getByText("Dana@example.com", { selector: "bdi" });
    expect(address).toHaveAttribute("dir", "ltr");
    expect(document.getElementById("full_name")).toBeNull();
    // No red line pretending a field is wrong: the page is the message.
    expect(
      screen.queryByText(t("publicJobs:application.errors.emailAlreadyRegistered")),
    ).toBeNull();
  });

  it("signs in from the page with the address typed in, and comes back to this job's form", async () => {
    await applyAndSubmit();

    const login = await screen.findByRole("link", {
      name: t("publicJobs:accountExists.login"),
    });
    // The address is handed over in memory, never in the URL or router state.
    expect(login).toHaveAttribute("href", "/login?redirect=%2Fjobs%2F11%2Fapply");
    fireEvent.click(login);

    const email = await screen.findByLabelText(t("auth:login.emailLabel"));
    expect(email).toHaveValue("Dana@example.com");
    expectNoAddressInRouterState();
    auth.login.mockResolvedValueOnce(undefined);
    fireEvent.change(screen.getByLabelText(t("auth:login.passwordLabel")), {
      target: { value: "CorrectHorse1!" },
    });
    fireEvent.submit(email.closest("form")!);

    await waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent(/^\/jobs\/11\/apply$/),
    );
    expect(auth.login).toHaveBeenCalledWith(
      expect.objectContaining({ email: "Dana@example.com" }),
    );
  });

  it("offers a password reset with the address typed in", async () => {
    await applyAndSubmit();

    const forgot = await screen.findByRole("link", {
      name: t("publicJobs:accountExists.forgotPassword"),
    });
    // The job rides along (not the address), so the reset can sign in back to it.
    expect(forgot).toHaveAttribute("href", "/forgot-password?redirect=%2Fjobs%2F11%2Fapply");
    fireEvent.click(forgot);

    expect(await screen.findByRole("textbox")).toHaveValue("Dana@example.com");
    expectNoAddressInRouterState();
  });

  it("hands the address over once: the next visit to the sign-in form starts empty", async () => {
    await applyAndSubmit();

    fireEvent.click(
      await screen.findByRole("link", { name: t("publicJobs:accountExists.forgotPassword") }),
    );
    expect(await screen.findByRole("textbox")).toHaveValue("Dana@example.com");
    // The reset page links back to sign-in; the address was already taken.
    fireEvent.click(screen.getByRole("link", { name: t("auth:forgotPassword.backToLogin") }));
    expect(await screen.findByLabelText(t("auth:login.emailLabel"))).toHaveValue("");
  });

  it("leaves nothing behind when the sign-in link opens in another tab", async () => {
    await applyAndSubmit();

    // A modified click opens a new tab, which can't see this tab's memory.
    fireEvent.click(
      await screen.findByRole("link", { name: t("publicJobs:accountExists.login") }),
      { ctrlKey: true },
    );
    expect(peekAuthPrefillEmail()).toBe("");
  });

  it("can go back to the form, everything kept, to use another address", async () => {
    await applyAndSubmit();

    fireEvent.click(
      await screen.findByRole("button", {
        name: t("publicJobs:accountExists.useAnotherEmail"),
      }),
    );

    const email = await waitFor(() => {
      const el = document.getElementById("email");
      if (!el) throw new Error("no email field yet");
      return el;
    });
    expect(email).toHaveValue("Dana@example.com");
    await waitFor(() => expect(email).toHaveFocus());
    expect(document.getElementById("full_name")).toHaveValue("דנה כהן");
  });

  it("a signed-in candidate isn't sent to sign in: the refusal stays on the email field", async () => {
    auth.user = { role: UserRole.CANDIDATE, email: "dana@example.com" };
    auth.isAuthenticated = true;
    await applyAndSubmit();

    expect(
      await screen.findByText(t("publicJobs:application.errors.emailAlreadyRegistered")),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: t("publicJobs:accountExists.title") }),
    ).toBeNull();
  });
});
