/**
 * Admin forms: a refused save focuses the first invalid field, which is
 * described by its error, and a refusal the server pins on a field (the
 * contact email already used, an address already invited) shows under that
 * field instead of a toast or a line at the bottom of the dialog.
 */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import EditCompanyDialog from "@/pages/admin/components/EditCompanyDialog";
import InviteFormDialog from "@/pages/admin/components/InviteFormDialog";
import JobDialog from "@/pages/admin/components/JobDialog";
import type { CompanyProfileRead } from "@/types/auth";
import type { JobRead } from "@/types/jobs";

const { mockUpdateCompany, mockCreateInvite, toast } = vi.hoisted(() => ({
  mockUpdateCompany: vi.fn(),
  mockCreateInvite: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));
vi.mock("@/services/adminCompanies", () => ({ updateCompanyProfile: mockUpdateCompany }));
vi.mock("@/services/adminInvites", () => ({ createInvite: mockCreateInvite }));
vi.mock("@/services/adminApplications", () => ({
  getApplications: vi.fn(async () => ({ items: [], next_cursor: null })),
}));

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

const PROFILE = {
  id: 7,
  name: "אקמה",
  company_id: "123456789",
  address: "הרצל 1",
  contact_email: "ops@acme.co.il",
  contact_first_name: "דנה",
  contact_last_name: "כהן",
  contact_mobile_phone: "0501234567",
  contact_landline_phone: null,
} as unknown as CompanyProfileRead;

// The salary slider measures itself; jsdom has no ResizeObserver.
class NoopResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", NoopResizeObserver);

beforeEach(() => {
  mockUpdateCompany.mockReset();
  mockCreateInvite.mockReset();
  toast.error.mockReset();
});

describe("EditCompanyDialog", () => {
  const renderDialog = () =>
    render(<EditCompanyDialog profile={PROFILE} onClose={vi.fn()} onSaved={vi.fn()} />);
  const save = () => fireEvent.click(screen.getByRole("button", { name: t("common:save") }));
  const contactEmail = () => document.querySelector<HTMLInputElement>('[data-field="contact_email"] input')!;

  it("focuses the first invalid field on save, described by its error", async () => {
    renderDialog();
    const name = document.querySelector<HTMLInputElement>('[data-field="name"] input')!;
    fireEvent.change(name, { target: { value: "" } });
    save();

    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription(t("common:validation.required"));
    expect(mockUpdateCompany).not.toHaveBeenCalled();
  });

  it("puts 'email already used' under the contact email, not in a toast", async () => {
    mockUpdateCompany.mockRejectedValueOnce(httpError(409, "email exists"));
    renderDialog();
    fireEvent.change(contactEmail(), { target: { value: "taken@acme.co.il" } });
    save();

    await waitFor(() => expect(contactEmail()).toHaveFocus());
    expect(contactEmail()).toHaveAccessibleDescription(t("admin:companies.errors.emailExists"));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("puts a 422 on the contact's names under those fields, not in a toast", async () => {
    mockUpdateCompany.mockRejectedValueOnce(
      httpError(422, [
        { loc: ["body", "contact_first_name"], msg: "too short", type: "string_too_short" },
        { loc: ["body", "contact_last_name"], msg: "too short", type: "string_too_short" },
      ]),
    );
    renderDialog();
    fireEvent.change(contactEmail(), { target: { value: "new@acme.co.il" } });
    save();

    const first = await screen.findByRole("textbox", { name: t("admin:companies.fields.contactFirstName") });
    await waitFor(() => expect(first).toHaveFocus());
    expect(first).toHaveAccessibleDescription(t("admin:companies.validation.contactFirstName"));
    expect(
      screen.getByRole("textbox", { name: t("admin:companies.fields.contactLastName") }),
    ).toHaveAccessibleDescription(t("admin:companies.validation.contactLastName"));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("still toasts a failure that belongs to no field", async () => {
    mockUpdateCompany.mockRejectedValueOnce(httpError(500, "boom"));
    renderDialog();
    fireEvent.change(contactEmail(), { target: { value: "new@acme.co.il" } });
    save();
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(t("admin:companies.errors.saveFailed")),
    );
  });
});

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

describe("JobDialog", () => {
  const JOB = {
    id: 3,
    company_id: 7,
    title: "מנהל פעילות",
    short_description: "ניהול שוטף",
    description: "תיאור",
    requirements: [{ text: "ניסיון" }, { text: "אנגלית" }, { text: "רישיון" }],
    tags: [],
    is_featured: false,
    location: "ירושלים",
    salary_min: 10000,
    salary_max: 15000,
    status: "published",
  } as unknown as JobRead;

  it("names the title box and focuses it, described by its error, when it is emptied", async () => {
    render(
      <MemoryRouter>
        <JobDialog
          job={JOB}
          onClose={vi.fn()}
          onSaved={vi.fn()}
          onError={vi.fn()}
          onDelete={vi.fn()}
        />
      </MemoryRouter>,
    );
    const title = screen.getByRole("textbox", { name: t("admin:jobs.fields.title") });
    fireEvent.change(title, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: t("common:save") }));

    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription(t("common:validation.required"));
  });

  it("links the location and description errors to their fields", async () => {
    render(
      <MemoryRouter>
        <JobDialog
          job={{ ...JOB, description: "" } as JobRead}
          onClose={vi.fn()}
          onSaved={vi.fn()}
          onError={vi.fn()}
          onDelete={vi.fn()}
        />
      </MemoryRouter>,
    );
    const location = document.getElementById("location")!;
    // Save is enabled once the form is dirty; a blank location is still empty.
    fireEvent.change(location, { target: { value: " " } });
    fireEvent.click(screen.getByRole("button", { name: t("common:save") }));

    await waitFor(() => expect(location).toHaveFocus());
    expect(location).toHaveAccessibleDescription(t("common:validation.required"));
    const description = screen.getByRole("textbox", { name: t("admin:jobs.fields.description") });
    expect(description).toBeInvalid();
  });
});
