/**
 * Site audit B1: with "create me an account" ticked and a missing, weak or
 * mismatched password, the error rendered ~1500px below the sticky submit
 * button and nothing moved, so the click looked dead. A refused submit must
 * focus the field at fault and say so beside the button.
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
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: t("publicJobs:application.submitText") }));
}

describe("ApplicationPage claim-account submit errors", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  it("focuses the password field and explains beside the button when it is empty", async () => {
    await reachStepThree();
    submit();

    const password = document.getElementById("claim_password")!;
    await waitFor(() => expect(document.activeElement).toBe(password));
    expect(password).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(t("publicJobs:application.validation.passwordMin"))).toHaveAttribute(
      "id",
      password.getAttribute("aria-describedby"),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      t("publicJobs:application.validation.fixBeforeSubmit"),
    );
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("focuses the confirmation field on a mismatch", async () => {
    await reachStepThree();
    fireEvent.change(document.getElementById("claim_password")!, { target: { value: "Strong-Pass-1" } });
    fireEvent.change(document.getElementById("claim_password_confirm")!, { target: { value: "Strong-Pass-2" } });
    submit();

    const confirm = document.getElementById("claim_password_confirm")!;
    await waitFor(() => expect(document.activeElement).toBe(confirm));
    expect(confirm).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(t("publicJobs:application.validation.passwordMismatch"))).toBeInTheDocument();
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  it("clears the bar message once the password is edited", async () => {
    await reachStepThree();
    submit();
    await screen.findByRole("alert");
    fireEvent.change(document.getElementById("claim_password")!, { target: { value: "S" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("submits when both passwords are valid and match", async () => {
    mockSubmit.mockResolvedValueOnce(undefined);
    await reachStepThree();
    fireEvent.change(document.getElementById("claim_password")!, { target: { value: "Strong-Pass-1" } });
    fireEvent.change(document.getElementById("claim_password_confirm")!, { target: { value: "Strong-Pass-1" } });
    submit();
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit.mock.calls[0][3]).toEqual({ password: "Strong-Pass-1" });
  });

  it("brings a server error at the top of the form into focus", async () => {
    mockSubmit.mockRejectedValueOnce(new Error("network down"));
    await reachStepThree();
    fireEvent.click(screen.getByRole("checkbox", { name: t("publicJobs:application.claim.toggle") }));
    submit();

    const alert = await screen.findByText(t("publicJobs:application.errors.generic"));
    await waitFor(() => expect(document.activeElement).toBe(alert.closest("[role=alert]")));
  });
});
