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
import InviteFormDialog from "@/pages/admin/components/InviteFormDialog";
import JobDialog from "@/pages/admin/components/JobDialog";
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

// The company edit form is the company page now: its field errors are covered in
// pages/admin/company/__tests__/AdminCompanyPage.test.tsx.

describe("InviteFormDialog", () => {
  const renderDialog = () =>
    render(<InviteFormDialog open onClose={vi.fn()} onSubmit={mockCreateInvite} />);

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
    mockCreateInvite.mockRejectedValueOnce(httpError(409, "invite_pending"));
    const input = await submit("new@acme.co.il");

    // Focus starts in the field, so wait for the error, then check focus stayed there.
    await waitFor(() =>
      expect(input).toHaveAccessibleDescription(t("admin:companies.inviteForm.errorPendingInvite")),
    );
    expect(input).toHaveFocus();
    expect(input).toBeInvalid();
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
