/**
 * #1366: a guest refused because the address has an account followed
 * "שכחת סיסמה?" (or "התחברות"), pressed Back, and found step 1 empty with no
 * CV. The form is now kept in memory (utils/applyDraft) and Back brings it
 * back as it was left; the reset's "check your email" page signs in back to
 * the job, and the sign-in carries the answers and the CV over.
 */
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ForgotPasswordPage from "@/pages/ForgotPasswordPage";
import LoginPage from "@/pages/LoginPage";
import ApplicationPage from "@/pages/public/ApplicationPage";
import { UserRole } from "@/types/enums";
import type { JobPublicRead } from "@/types/jobs";
import { clearApplyDrafts } from "@/utils/applyDraft";
import { clearAuthPrefillEmail } from "@/utils/authPrefill";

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
vi.mock("@/services/auth", async (original) => ({
  ...(await original<typeof import("@/services/auth")>()),
  requestPasswordReset: vi.fn(async () => {}),
}));
vi.mock("@/services/candidate", () => ({ getMe: vi.fn(async () => null) }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(
    async (id: number) =>
      ({
        id,
        title: "מנהל פעילות",
        location: "ירושלים",
        my_application: null,
      }) as JobPublicRead,
  ),
  submitApplication: mockSubmit,
}));

const t = (key: string) => i18n.t(key);
const CV = new File(["%PDF-1.4"], "dana-cv.pdf", { type: "application/pdf" });

function conflict(detail: object) {
  return Object.assign(new Error("409"), {
    isAxiosError: true,
    response: { status: 409, data: { detail } },
  });
}

/** The browser's Back and Forward, and a plain link to the job's form (a fresh visit). */
function History() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return (
    <>
      <p data-testid="where">{`${pathname}${search}`}</p>
      <button type="button" onClick={() => navigate(-1)}>
        back
      </button>
      <button type="button" onClick={() => navigate(1)}>
        forward
      </button>
      <Link to="/jobs/11/apply">fresh visit</Link>
      <Link to="/">home</Link>
    </>
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const continueButton = () =>
  screen.getByRole("button", { name: t("publicJobs:application.steps.continue") });

async function fillAndSubmit() {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/", "/jobs/11/apply"]} initialIndex={1}>
        <History />
        <Routes>
          <Route path="/" element={<p>home page</p>} />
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
  fireEvent.change(document.getElementById("email")!, {
    target: { value: "Dana@example.com" },
  });
  fireEvent.change(document.getElementById("phone")!, {
    target: { value: "0501234567" },
  });
  fireEvent.click(continueButton());
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>("input[type=file]");
    if (!el) throw new Error("no file input yet");
    return el;
  });
  fireEvent.change(input, { target: { files: [CV] } });
  fireEvent.click(continueButton());
  await screen.findByRole("button", { name: t("publicJobs:application.submitText") });
  fireEvent.change(document.getElementById("service_concept")!, {
    target: { value: "שירות מכל הלב" },
  });
  for (const box of screen.queryAllByRole("checkbox")) {
    if (box.getAttribute("name") !== "claim") fireEvent.click(box);
  }
  const claim = screen.queryByRole("checkbox", {
    name: t("publicJobs:application.claim.toggle"),
  });
  if (claim && (claim as HTMLInputElement).checked) fireEvent.click(claim);
  fireEvent.click(
    screen.getByRole("button", { name: t("publicJobs:application.submitText") }),
  );
}

const refusalHeading = () =>
  screen.findByRole("heading", { level: 1, name: t("publicJobs:accountExists.title") });

async function expectEverythingKept() {
  // The refusal page again, as it was left; its way back to the form keeps it all.
  await refusalHeading();
  fireEvent.click(
    screen.getByRole("button", { name: t("publicJobs:accountExists.useAnotherEmail") }),
  );
  await waitFor(() =>
    expect(document.getElementById("email")).toHaveValue("Dana@example.com"),
  );
  expect(document.getElementById("full_name")).toHaveValue("דנה כהן");
  expect(document.getElementById("phone")).toHaveValue("0501234567");
  // Steps 2 and 3 were reached, so the stepper can jump straight to them.
  fireEvent.click(continueButton());
  expect(await screen.findByText("dana-cv.pdf")).toBeInTheDocument();
  fireEvent.click(continueButton());
  await waitFor(() =>
    expect(document.getElementById("service_concept")).toHaveValue("שירות מכל הלב"),
  );
}

describe("the apply form across the sign-in and reset pages", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    mockSubmit.mockRejectedValueOnce(
      conflict({ error_code: "email_already_registered" }),
    );
    auth.login.mockReset();
    auth.user = null;
    auth.isAuthenticated = false;
    clearApplyDrafts();
    clearAuthPrefillEmail();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("Back from the password reset brings back the refusal, the fields, the CV and the steps", async () => {
    await fillAndSubmit();
    await refusalHeading();
    fireEvent.click(
      screen.getByRole("link", { name: t("publicJobs:accountExists.forgotPassword") }),
    );
    expect(await screen.findByRole("textbox")).toHaveValue("Dana@example.com");

    press("back");
    await expectEverythingKept();
  });

  it("Back from the sign-in brings it back too", async () => {
    await fillAndSubmit();
    await refusalHeading();
    fireEvent.click(
      screen.getByRole("link", { name: t("publicJobs:accountExists.login") }),
    );
    await screen.findByLabelText(t("auth:login.emailLabel"));

    press("back");
    await expectEverythingKept();
  });

  it("survives Forward then Back again", async () => {
    await fillAndSubmit();
    await refusalHeading();
    fireEvent.click(
      screen.getByRole("link", { name: t("publicJobs:accountExists.forgotPassword") }),
    );
    await screen.findByRole("textbox");

    press("back");
    await refusalHeading();
    press("forward");
    await waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent(/^\/forgot-password/),
    );
    press("back");
    await expectEverythingKept();
  });

  it("a fresh visit to the form starts empty, and Back to the old entry then has nothing", async () => {
    await fillAndSubmit();
    await refusalHeading();
    fireEvent.click(
      screen.getByRole("link", { name: t("publicJobs:accountExists.forgotPassword") }),
    );
    await screen.findByRole("textbox");

    fireEvent.click(screen.getByRole("link", { name: "fresh visit" }));
    const name = await screen.findByLabelText(/שם מלא/);
    expect(name).toHaveValue("");
    expect(document.getElementById("email")).toHaveValue("");
    // The visit took the draft (read once), and it left nothing typed to keep.
    press("back");
    await screen.findByRole("textbox");
    press("back");
    expect(await screen.findByLabelText(/שם מלא/)).toHaveValue("");
  });

  it("the reset's confirmation signs in back to the job", async () => {
    await fillAndSubmit();
    await refusalHeading();
    const forgot = screen.getByRole("link", {
      name: t("publicJobs:accountExists.forgotPassword"),
    });
    expect(forgot).toHaveAttribute(
      "href",
      "/forgot-password?redirect=%2Fjobs%2F11%2Fapply",
    );
    fireEvent.click(forgot);
    await screen.findByRole("textbox");
    // The address is never in the URL.
    expect(screen.getByTestId("where")).not.toHaveTextContent(/example/i);

    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    await screen.findByRole("heading", { name: t("auth:forgotPassword.success.title") });
    const backToLogin = screen.getByRole("link", {
      name: t("auth:forgotPassword.success.backToLogin"),
    });
    expect(
      screen.getByText(t("auth:forgotPassword.success.returnToApplication")),
    ).toBeInTheDocument();
    expect(backToLogin).toHaveAttribute("href", "/login?redirect=%2Fjobs%2F11%2Fapply");
  });

  it("the confirmation names the application only when the way back is one", async () => {
    render(
      <HelmetProvider>
        <MemoryRouter initialEntries={["/forgot-password?redirect=%2Fcandidate%2Fprofile"]}>
          <Routes>
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          </Routes>
        </MemoryRouter>
      </HelmetProvider>,
    );
    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "dana@example.com" },
    });
    fireEvent.submit(screen.getByRole("textbox").closest("form")!);
    await screen.findByRole("heading", { name: t("auth:forgotPassword.success.title") });
    expect(
      screen.queryByText(t("auth:forgotPassword.success.returnToApplication")),
    ).toBeNull();
    // The safe redirect still rides on the sign-in link.
    expect(
      screen.getByRole("link", { name: t("auth:forgotPassword.success.backToLogin") }),
    ).toHaveAttribute("href", "/login?redirect=%2Fcandidate%2Fprofile");
  });

  it("after signing in as that account, the answers and the CV are there, on the last step", async () => {
    await fillAndSubmit();
    await refusalHeading();
    fireEvent.click(
      screen.getByRole("link", { name: t("publicJobs:accountExists.login") }),
    );
    const email = await screen.findByLabelText(t("auth:login.emailLabel"));
    auth.login.mockImplementationOnce(async () => {
      auth.user = { role: UserRole.CANDIDATE, email: "dana@example.com" };
      auth.isAuthenticated = true;
      return null;
    });
    fireEvent.change(screen.getByLabelText(t("auth:login.passwordLabel")), {
      target: { value: "CorrectHorse1!" },
    });
    fireEvent.submit(email.closest("form")!);

    await waitFor(() =>
      expect(screen.getByTestId("where")).toHaveTextContent(/^\/jobs\/11\/apply$/),
    );
    await waitFor(() =>
      expect(document.getElementById("service_concept")).toHaveValue("שירות מכל הלב"),
    );
    expect(
      screen.queryByRole("heading", { name: t("publicJobs:accountExists.title") }),
    ).toBeNull();
    // The step's heading is announced, as on any step change.
    await waitFor(() => expect(document.activeElement?.id).toBe("apply-step-heading"));
    fireEvent.click(
      screen.getByRole("button", { name: t("publicJobs:application.steps.back") }),
    );
    expect(await screen.findByText("dana-cv.pdf")).toBeInTheDocument();
  });

  it("is gone once the application is sent: Back after a success starts empty", async () => {
    mockSubmit.mockReset();
    mockSubmit.mockResolvedValueOnce(undefined);
    await fillAndSubmit();
    await screen.findByRole("heading", { level: 1 });
    await act(async () => {
      fireEvent.click(screen.getByRole("link", { name: "home" }));
    });
    await screen.findByText("home page");

    press("back");
    expect(await screen.findByLabelText(/שם מלא/)).toHaveValue("");
  });
});
