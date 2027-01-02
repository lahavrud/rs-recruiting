/**
 * The companies page's create and invite dialogs: they check the form themselves (an error under
 * its field, focused), send through the caller's hook, and say a failure that belongs to no field
 * as a line under the form that takes focus.
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import CreateCompanyDialog from "@/pages/admin/components/CreateCompanyDialog";
import InviteFormDialog from "@/pages/admin/components/InviteFormDialog";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/hooks/useToast", () => ({ useToast: () => toast }));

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

/** A refusal that arrives after a round trip, as a server's does. */
const ROUND_TRIP_MS = 20;
const refuse = (err: AxiosError) =>
  vi.fn(() => new Promise((_, reject) => setTimeout(() => reject(err), ROUND_TRIP_MS)));

/**
 * A send the test answers itself. The create dialog's confirm step hands focus back to the form
 * when it closes (Radix, on a timeout), so a test that checks where a failure puts focus refuses
 * only once that has happened, as a real request's answer does, instead of racing it.
 */
function held() {
  let answer: (err: AxiosError) => void = () => undefined;
  const send = vi.fn(() => new Promise<never>((_, reject) => (answer = reject)));
  return { send, refuse: (err: AxiosError) => answer(err) };
}

beforeEach(() => {
  toast.success.mockReset();
  toast.error.mockReset();
});

describe("CreateCompanyDialog", () => {
  const VALID: Record<string, string> = {
    "admin:companies.fields.name": " אופק שירותים ",
    "admin:companies.fields.companyId": "512345678",
    "admin:companies.fields.address": "הרכבת 5, תל אביב",
    "admin:companies.fields.contactEmail": "hr@ofek.co.il",
    "admin:companies.fields.contactFirstName": "עידו",
    "admin:companies.fields.contactLastName": "ברק",
    "admin:companies.fields.contactMobile": "0541234567",
  };

  function renderDialog(onSubmit = vi.fn(), onCreated = vi.fn()) {
    render(
      <CreateCompanyDialog
        open
        onClose={vi.fn()}
        onSubmit={onSubmit}
        onCreated={onCreated}
      />,
    );
    return { onSubmit, onCreated };
  }

  const box = (key: string) =>
    screen.getByRole("textbox", { name: new RegExp(`^${t(key)}`) });
  const submit = () =>
    fireEvent.click(
      screen.getByRole("button", { name: t("admin:companies.createSubmit") }),
    );

  function fillValid() {
    for (const [key, value] of Object.entries(VALID))
      fireEvent.change(box(key), { target: { value } });
  }

  async function confirm() {
    const dialog = await screen.findByRole("dialog", {
      name: t("admin:companies.createConfirmTitle"),
    });
    fireEvent.click(
      within(dialog).getByRole("button", { name: t("admin:companies.createSubmit") }),
    );
  }

  /** Confirms, then waits until the confirm step has closed and focus is back in the form. */
  async function confirmAndSettle() {
    const form = screen.getByRole("dialog", { name: t("admin:companies.newCompanyModalTitle") });
    await confirm();
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: t("admin:companies.createConfirmTitle") })).toBeNull();
      expect(form).toContainElement(document.activeElement as HTMLElement);
    });
  }

  it("groups the fields under the company and its contact, marking only the landline optional", () => {
    renderDialog();
    expect(
      screen.getByRole("group", { name: t("admin:companies.formSections.company") }),
    ).toBeInTheDocument();
    const contact = screen.getByRole("group", {
      name: t("admin:companies.formSections.contact"),
    });
    expect(within(contact).getByText(`(${t("common:optional")})`)).toBeInTheDocument();
    expect(screen.queryByText("*")).toBeNull();
  });

  it("focuses the first empty field, described by its error, and sends nothing", async () => {
    const { onSubmit } = renderDialog();
    submit();
    const name = box("admin:companies.fields.name");
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription(t("common:validation.required"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("asks once, then creates the company with the values trimmed", async () => {
    const created = { id: 42, name: "אופק שירותים" };
    const { onSubmit, onCreated } = renderDialog(vi.fn().mockResolvedValue(created));
    fillValid();
    submit();
    await confirm();
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(created));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ name: "אופק שירותים", contact_landline_phone: null }),
    );
    expect(toast.success).toHaveBeenCalledWith(t("admin:companies.createdToast"));
  });

  it("puts an email already in use under the email field and focuses it", async () => {
    const server = held();
    renderDialog(server.send);
    fillValid();
    submit();
    await confirmAndSettle();
    server.refuse(httpError(409, "email_already_exists"));
    const email = box("admin:companies.fields.contactEmail");
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription(t("admin:companies.errors.emailExists"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says any other failure under the form and moves focus to it", async () => {
    const server = held();
    const { onCreated } = renderDialog(server.send);
    fillValid();
    submit();
    await confirmAndSettle();
    server.refuse(httpError(500, "boom"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t("admin:companies.errors.createFailed"));
    await waitFor(() => expect(alert).toHaveFocus());
    expect(onCreated).not.toHaveBeenCalled();
  });
});

describe("InviteFormDialog", () => {
  function renderDialog(onSubmit = vi.fn(), onClose = vi.fn()) {
    render(<InviteFormDialog open onClose={onClose} onSubmit={onSubmit} />);
    return { onSubmit, onClose };
  }
  const input = () =>
    screen.getByRole("textbox", { name: t("admin:companies.inviteForm.emailLabel") });
  const submit = () =>
    fireEvent.click(
      screen.getByRole("button", {
        name: t("admin:companies.inviteForm.submitButton"),
      }),
    );

  it("says in a line what the invite does, with no diagram", () => {
    renderDialog();
    expect(screen.getByRole("dialog")).toHaveAccessibleDescription(
      t("admin:companies.inviteForm.description"),
    );
    expect(
      screen.getByRole("dialog").querySelector("svg:not([aria-hidden])"),
    ).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("refuses an empty or malformed address under the field, without sending", async () => {
    const { onSubmit } = renderDialog();
    submit();
    await waitFor(() => expect(input()).toHaveFocus());
    expect(input()).toHaveAccessibleDescription(t("common:validation.required"));
    fireEvent.change(input(), { target: { value: "not-an-address" } });
    submit();
    await waitFor(() =>
      expect(input()).toHaveAccessibleDescription(
        t("admin:companies.validation.email"),
      ),
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sends the trimmed address, then says so and closes", async () => {
    const { onSubmit, onClose } = renderDialog(vi.fn().mockResolvedValue({ id: 1 }));
    fireEvent.change(input(), { target: { value: "  hr@keshet.co.il " } });
    fireEvent.submit(input().closest("form")!);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSubmit).toHaveBeenCalledWith({ email: "hr@keshet.co.il" });
    expect(toast.success).toHaveBeenCalledWith(
      t("admin:companies.inviteForm.successMessage"),
    );
  });

  it("puts an address that already has a live invite under the field, as such", async () => {
    renderDialog(refuse(httpError(409, "invite_pending")));
    fireEvent.change(input(), { target: { value: "hr@keshet.co.il" } });
    submit();
    await waitFor(() =>
      expect(input()).toHaveAccessibleDescription(t("admin:companies.inviteForm.errorPendingInvite")),
    );
    expect(input()).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("puts an address that already has an account under the field", async () => {
    renderDialog(refuse(httpError(409, "email_already_exists")));
    fireEvent.change(input(), { target: { value: "hr@keshet.co.il" } });
    submit();
    await waitFor(() =>
      expect(input()).toHaveAccessibleDescription(t("admin:companies.inviteForm.errorEmailExists")),
    );
    expect(input()).toHaveFocus();
  });

  it("focuses the form-level line for a failure that belongs to no field", async () => {
    renderDialog(refuse(httpError(500, "boom")));
    fireEvent.change(input(), { target: { value: "hr@keshet.co.il" } });
    submit();
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveFocus());
  });
});
