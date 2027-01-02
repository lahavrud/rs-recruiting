/**
 * Admin forms: a refused save focuses the first invalid field, which is
 * described by its error, and a refusal the server pins on a field (an
 * address already invited) shows under that field instead of a toast or a
 * line at the bottom of the dialog. The job form has its own tests
 * (pages/admin/jobForm/__tests__).
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import InviteFormDialog from "@/pages/admin/components/InviteFormDialog";

const { mockUpdateCompany, mockCreateInvite, toast } = vi.hoisted(() => ({
  mockUpdateCompany: vi.fn(),
  mockCreateInvite: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));
vi.mock("@/services/adminCompanies", () => ({ updateCompanyProfile: mockUpdateCompany }));
vi.mock("@/services/adminInvites", () => ({ createInvite: mockCreateInvite }));

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts);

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

beforeEach(() => {
  mockUpdateCompany.mockReset();
  mockCreateInvite.mockReset();
  toast.error.mockReset();
});

// The company edit form is the company page now: its field errors are covered in
// pages/admin/company/__tests__/AdminCompanyPage.test.tsx.

describe("InviteFormDialog", () => {
  const renderDialog = () =>
    render(<InviteFormDialog open onClose={vi.fn()} onCreated={vi.fn()} />);

  async function submit(email: string) {
    renderDialog();
    const input = screen.getByRole("textbox", { name: t("admin:companies.inviteForm.emailLabel") });
    fireEvent.change(input, { target: { value: email } });
    fireEvent.click(
      screen.getByRole("button", { name: t("admin:companies.inviteForm.submitButton") }),
    );
    return input;
  }

  it("puts 'already invited' under the email field and focuses it", async () => {
    mockCreateInvite.mockRejectedValueOnce(httpError(409, "A pending invite already exists"));
    const input = await submit("new@acme.co.il");

    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toBeInvalid();
    expect(input).toHaveAccessibleDescription(
      t("admin:companies.inviteForm.errorPendingInvite"),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps any other failure as a form-level alert", async () => {
    mockCreateInvite.mockRejectedValueOnce(httpError(500, "boom"));
    await submit("new@acme.co.il");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      t("admin:companies.inviteForm.errorMessage"),
    );
  });
});
