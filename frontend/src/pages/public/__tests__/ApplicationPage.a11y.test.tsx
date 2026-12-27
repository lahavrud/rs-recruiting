/**
 * Accessibility audit F1/F2 (form errors and step changes on /jobs/:id/apply):
 * a refused "המשך" painted red text and left focus on the button, and a step
 * change moved nothing, so a screen-reader user heard neither. Now the first
 * invalid field takes focus and is described by its error, a step change
 * focuses the step's heading and renames the tab, and a refusal the server
 * pins on a field lands under that field.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationPage from "@/pages/public/ApplicationPage";
import type { JobPublicRead } from "@/types/jobs";
import { RESUME_MAX_FILE_SIZE_MB } from "@/utils/resume";

const { mockSubmit } = vi.hoisted(() => ({ mockSubmit: vi.fn() }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(async () => ({ id: 11, title: "מנהל פעילות", location: "ירושלים" }) as JobPublicRead),
  submitApplication: mockSubmit,
}));

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts);
const continueButton = () =>
  screen.getByRole("button", { name: t("publicJobs:application.steps.continue") });
const stepName = (n: 1 | 2 | 3) =>
  `${t("publicJobs:application.steps.indicator", { current: n, total: 3 })}: ${t(
    `publicJobs:application.steps.${({ 1: "identity", 2: "resume", 3: "questions" } as const)[n]}`,
  )}`;

function serverError(status: number, detail: unknown): AxiosError {
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { detail },
  });
}

async function renderPage() {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/jobs/11/apply"]}>
        <Routes>
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
  await screen.findByRole("textbox", { name: t("publicJobs:application.fullName") });
}

function fillIdentity() {
  fireEvent.change(document.getElementById("full_name")!, { target: { value: "דנה כהן" } });
  fireEvent.change(document.getElementById("email")!, { target: { value: "dana@example.com" } });
  fireEvent.change(document.getElementById("phone")!, { target: { value: "0501234567" } });
}

function pickCv() {
  const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
  fireEvent.change(document.querySelector<HTMLInputElement>("input[type=file]")!, {
    target: { files: [file] },
  });
}

async function reachStepThreeAndAccept() {
  await renderPage();
  fillIdentity();
  fireEvent.click(continueButton());
  await screen.findByRole("heading", { name: stepName(2) });
  pickCv();
  fireEvent.click(continueButton());
  await screen.findByRole("heading", { name: stepName(3) });
  fireEvent.click(
    screen.getByRole("checkbox", { name: t("publicJobs:application.termsConsentCheckbox") }),
  );
  fireEvent.click(
    screen.getByRole("checkbox", { name: t("publicJobs:application.privacyConsentCheckbox") }),
  );
}

describe("ApplicationPage errors and step changes for assistive tech", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("on an empty step 1, focuses the first invalid field, described by its error", async () => {
    await renderPage();
    fireEvent.click(continueButton());

    const fullName = screen.getByRole("textbox", { name: t("publicJobs:application.fullName") });
    await waitFor(() => expect(fullName).toHaveFocus());
    expect(fullName).toBeInvalid();
    expect(fullName).toHaveAccessibleDescription(
      t("publicJobs:application.validation.fullNameRequired"),
    );
    // The other errors are linked too, and every region is polite.
    expect(screen.getByRole("textbox", { name: t("publicJobs:application.email") })).toBeInvalid();
    expect(document.getElementById("phone-error")).toHaveAttribute("aria-live", "polite");
  });

  it("marks the phone field required (F3)", async () => {
    await renderPage();
    expect(screen.getByRole("textbox", { name: t("publicJobs:application.phone") })).toBeRequired();
  });

  it("on a step change, focuses the new step's heading and names the step in the title", async () => {
    await renderPage();
    await waitFor(() => expect(document.title).toContain(stepName(1)));
    fillIdentity();
    fireEvent.click(continueButton());

    const heading = await screen.findByRole("heading", { level: 2, name: stepName(2) });
    await waitFor(() => expect(heading).toHaveFocus());
    await waitFor(() => expect(document.title).toContain(stepName(2)));

    fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.steps.back") }));
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 2, name: stepName(1) })).toHaveFocus(),
    );
  });

  it("on step 2 without a CV, focuses the upload button, described by the error and hint", async () => {
    await renderPage();
    fillIdentity();
    fireEvent.click(continueButton());
    await screen.findByRole("heading", { name: stepName(2) });
    fireEvent.click(continueButton());

    const upload = screen.getByRole("button", { name: t("publicJobs:application.resumeUpload") });
    await waitFor(() => expect(upload).toHaveFocus());
    expect(upload).toHaveAccessibleDescription(
      expect.stringContaining(t("publicJobs:application.resumeErrors.required")),
    );
  });

  it("keeps the CV's file input out of the tab order and the tree (F4)", async () => {
    await renderPage();
    fillIdentity();
    fireEvent.click(continueButton());
    await screen.findByRole("heading", { name: stepName(2) });
    const input = document.querySelector("input[type=file]");
    expect(input).toHaveAttribute("tabindex", "-1");
    expect(input).toHaveAttribute("aria-hidden", "true");
  });

  it("puts a field the server refused back on its step, under the field, focused", async () => {
    mockSubmit.mockRejectedValueOnce(
      serverError(422, { error_code: "invalid_fields", fields: ["phone"] }),
    );
    await reachStepThreeAndAccept();
    fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));

    const phone = await screen.findByRole("textbox", { name: t("publicJobs:application.phone") });
    await waitFor(() => expect(phone).toHaveFocus());
    expect(phone).toHaveAccessibleDescription(t("publicJobs:application.validation.phoneFormat"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts 'email already registered' under step 1's email field, focused", async () => {
    mockSubmit.mockRejectedValueOnce(serverError(409, { error_code: "email_already_registered" }));
    await reachStepThreeAndAccept();
    fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));

    const email = await screen.findByRole("textbox", { name: t("publicJobs:application.email") });
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription(
      t("publicJobs:application.errors.emailAlreadyRegistered"),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts a CV the server refused back on step 2", async () => {
    mockSubmit.mockRejectedValueOnce(serverError(413, "file_too_large"));
    await reachStepThreeAndAccept();
    fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));

    const replace = await screen.findByRole("button", {
      name: t("publicJobs:application.resumeReplace"),
    });
    await waitFor(() => expect(replace).toHaveFocus());
    expect(replace).toHaveAccessibleDescription(
      expect.stringContaining(
        t("publicJobs:application.resumeErrors.fileTooBig", { maxSize: RESUME_MAX_FILE_SIZE_MB }),
      ),
    );
  });

  it("keeps a failure that belongs to no field as a form-level alert", async () => {
    mockSubmit.mockRejectedValueOnce(serverError(500, "boom"));
    await reachStepThreeAndAccept();
    fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("publicJobs:application.errors.generic"),
    );
  });
});
