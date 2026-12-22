/**
 * Site audit B16 (with B1): the submit button stayed disabled until both
 * consent boxes were ticked, with nothing saying why; the boxes sit far above
 * the sticky bar. The button stays enabled, a quiet line beside it says what
 * is missing, and a press moves focus to the first unticked box.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationPage from "@/pages/public/ApplicationPage";
import type { JobPublicRead } from "@/types/jobs";

const { mockSubmit } = vi.hoisted(() => ({ mockSubmit: vi.fn() }));

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(async () => ({ id: 11, title: "מנהל פעילות", location: "ירושלים" }) as JobPublicRead),
  submitApplication: mockSubmit,
}));

const t = (key: string) => i18n.t(key);

async function reachStepThree() {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={["/jobs/11/apply"]}>
        <Routes>
          <Route path="/jobs/:id/apply" element={<ApplicationPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  );
  fireEvent.change(await screen.findByLabelText(/שם מלא/), { target: { value: "דנה כהן" } });
  fireEvent.change(document.getElementById("email")!, { target: { value: "dana@example.com" } });
  fireEvent.change(document.getElementById("phone")!, { target: { value: "0501234567" } });
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }));

  const file = new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" });
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>("input[type=file]");
    if (!el) throw new Error("no file input yet");
    return el;
  });
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.steps.continue") }));
  await screen.findByText(t("publicJobs:application.claim.toggle"));
}

const submitButton = () => screen.getByRole("button", { name: t("publicJobs:application.submitText") });
const termsBox = () => screen.getByRole("checkbox", { name: t("publicJobs:application.termsConsentCheckbox") });
const privacyBox = () =>
  screen.getByRole("checkbox", { name: t("publicJobs:application.privacyConsentCheckbox") });

/**
 * Enter in a text field, as the HTML spec's implicit submission has it (jsdom
 * doesn't implement it): the form's default button, its first submit button,
 * is activated; when that button is disabled, nothing happens at all. That
 * is how the disabled button used to swallow Enter without a word.
 */
function pressEnterIn(form: HTMLFormElement) {
  const defaultButton = [...form.elements].find(
    (el): el is HTMLButtonElement => el instanceof HTMLButtonElement && el.type === "submit",
  );
  if (!defaultButton || defaultButton.disabled) return;
  fireEvent.click(defaultButton);
}

describe("ApplicationPage consent before submit", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("keeps the submit button enabled and says which consents are missing", async () => {
    await reachStepThree();
    expect(submitButton()).toBeEnabled();
    expect(screen.getByText(t("publicJobs:application.consentMissing.both"))).toBeInTheDocument();

    fireEvent.click(termsBox());
    expect(screen.getByText(t("publicJobs:application.consentMissing.privacy"))).toBeInTheDocument();
    fireEvent.click(privacyBox());
    expect(screen.queryByText(t("publicJobs:application.consentMissing.privacy"))).toBeNull();
  });

  it("moves focus to the first unticked box on press and does not submit", async () => {
    await reachStepThree();
    fireEvent.click(privacyBox());
    fireEvent.click(submitButton());

    await waitFor(() => expect(document.activeElement).toBe(termsBox()));
    expect(screen.getByText(t("publicJobs:application.validation.termsRequired"))).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("refuses an Enter-key submit the same way, then submits once both are ticked", async () => {
    mockSubmit.mockResolvedValueOnce(undefined);
    await reachStepThree();
    const form = document.getElementById("apply-form") as HTMLFormElement;
    pressEnterIn(form);

    await waitFor(() => expect(document.activeElement).toBe(termsBox()));
    expect(screen.getByText(t("publicJobs:application.validation.termsRequired"))).toBeInTheDocument();
    expect(screen.getByText(t("publicJobs:application.validation.privacyRequired"))).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();

    fireEvent.click(termsBox());
    fireEvent.click(privacyBox());
    pressEnterIn(form);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  });

  it("clears the refusal once the missing box is ticked, then submits", async () => {
    mockSubmit.mockResolvedValueOnce(undefined);
    await reachStepThree();
    fireEvent.click(submitButton());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("publicJobs:application.validation.fixBeforeSubmit"),
    );

    fireEvent.click(termsBox());
    fireEvent.click(privacyBox());
    expect(screen.queryByRole("alert")).toBeNull();

    fireEvent.click(submitButton());
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["terms", "termsConsentReadFull", "termsConsentAccept", termsBox],
    ["privacy", "privacyConsentReadFull", "privacyConsentAccept", privacyBox],
  ] as const)(
    "ticks the %s box only from the full text's accept button, and returns focus to it",
    async (_name, readKey, acceptKey, box) => {
      await reachStepThree();

      const trigger = screen.getByRole("button", { name: t(`publicJobs:application.${readKey}`) });
      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("button", { name: t("common:close") }));
      expect(screen.queryByRole("button", { name: t(`publicJobs:application.${acceptKey}`) })).toBeNull();
      expect(box()).not.toBeChecked();
      // Focus goes back to the link that opened the text, not to <body>.
      expect(document.activeElement).toBe(trigger);

      fireEvent.click(trigger);
      fireEvent.click(screen.getByRole("button", { name: t(`publicJobs:application.${acceptKey}`) }));
      expect(box()).toBeChecked();
      // After an accept, to the box it just ticked.
      expect(document.activeElement).toBe(box());
    },
  );
});
