/**
 * The job form as the admin uses it: create and edit in one dialog, the form's own checks
 * (focus on the first refused field, described by its error), the exact body each endpoint
 * receives, delete behind one confirmation, and no fetch of the job's applications.
 */
import { useState } from "react";

import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import { JobStatus } from "@/types/enums";
import type { JobRead } from "@/types/jobs";

import JobFormDialog from "../JobFormDialog";

const { api } = vi.hoisted(() => ({
  api: {
    createJob: vi.fn(),
    updateJob: vi.fn(),
    deleteJob: vi.fn(),
    getActiveCompanies: vi.fn(),
    getApplications: vi.fn(),
  },
}));
vi.mock("@/services/adminJobs", () => ({
  createJob: api.createJob,
  updateJob: api.updateJob,
  deleteJob: api.deleteJob,
}));
vi.mock("@/services/adminCompanies", () => ({
  getActiveCompanies: api.getActiveCompanies,
}));
// The old edit dialog fetched up to 100 applications just to count them; nothing here may.
vi.mock("@/services/adminApplications", () => ({
  getApplications: api.getApplications,
}));

const t = (key: string, opts?: Record<string, unknown>) => i18n.t(key, opts);

const COMPANIES = [
  { company_profile: { id: 11, name: "אקמה נכסים" } },
  { company_profile: { id: 12, name: "בית הנדסה" } },
];

const JOB = {
  id: 4,
  company_id: 11,
  company_name: "אקמה נכסים",
  title: "מנהל אחזקה",
  short_description: "אחזקת קמפוס",
  description: "תיאור מלא",
  requirements: [{ text: "ניסיון" }, { text: "רישיון" }, { text: "אנגלית" }],
  tags: ["רכב"],
  is_featured: false,
  location: "חיפה",
  salary_min: 18000,
  salary_max: 25000,
  status: JobStatus.PUBLISHED,
} as unknown as JobRead;

function http(status: number, detail: unknown = "boom") {
  const headers = new AxiosHeaders();
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: { detail },
  });
}

const field = (label: string) =>
  screen.getByLabelText(label, { selector: "input, textarea" });
const type = (label: string, value: string) =>
  fireEvent.change(field(label), { target: { value } });

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getActiveCompanies.mockResolvedValue({ items: COMPANIES, next_cursor: null });
});

function renderCreate(over: Partial<Parameters<typeof JobFormDialog>[0]> = {}) {
  const props = { onClose: vi.fn(), onCreated: vi.fn(), onError: vi.fn() };
  render(<JobFormDialog mode="create" open {...props} {...(over as object)} />);
  return props;
}

function EditHarness({
  job = JOB,
  onSaved = vi.fn(),
  onDeleted = vi.fn(),
  onError = vi.fn(),
}) {
  const [current, setCurrent] = useState<JobRead>(job);
  return (
    <JobFormDialog
      mode="edit"
      open
      job={current}
      onClose={vi.fn()}
      onSaved={(next) => {
        setCurrent(next);
        onSaved(next);
      }}
      onDeleted={onDeleted}
      onError={onError}
    />
  );
}

async function pickCompany(name: string) {
  const trigger = await screen.findByRole("button", { name: /^חברה/ });
  fireEvent.keyDown(trigger, { key: "Enter" });
  const option = await screen.findByRole("menuitemradio", { name });
  option.focus();
  fireEvent.keyDown(option, { key: "Enter" });
  // The menu closes and hands focus back to its button (as a person's next action would wait for).
  await waitFor(() => expect(trigger).toHaveFocus());
  expect(trigger).toHaveAccessibleName(`${t("admin:jobs.fields.company")} ${name}`);
}

function fillJob() {
  type(t("admin:jobs.fields.title"), "מנהל נכסים");
  type(t("admin:jobs.fields.location"), "תל אביב");
  type(t("admin:jobs.form.salaryMin"), "20,000");
  type(t("admin:jobs.form.salaryMax"), "26000");
  type(t("admin:jobs.form.shortDescription"), "ניהול תיק נכסים מסחרי");
  type(t("admin:jobs.fields.description"), "אחריות מלאה על תיק הנכסים.");
  type(
    t("admin:jobs.form.requirements"),
    "• ניסיון בניהול נכסים\n- רישיון נהיגה\n\nאנגלית",
  );
  type(t("admin:jobs.form.tags"), "רכב צמוד, קרן השתלמות");
}

describe("creating a job", () => {
  it("opens on the company, the first field, and Tab walks the fields in visual order", async () => {
    // The companies are still loading when the dialog opens: the picker is already there.
    let answer!: (page: object) => void;
    api.getActiveCompanies.mockImplementation(() => new Promise((r) => (answer = r)));
    renderCreate();
    const company = await screen.findByRole("button", { name: /^חברה/ });
    await waitFor(() => expect(company).toHaveFocus());
    expect(company).toHaveAttribute("aria-busy", "true");
    answer({ items: COMPANIES, next_cursor: null });
    // Loaded in place: the same button, still focused, now naming the choice to make.
    await waitFor(() =>
      expect(company).toHaveAccessibleName(`${t("admin:jobs.fields.company")} ${t("admin:jobs.form.companyPlaceholder")}`),
    );
    expect(company).toHaveFocus();
    const order = [...screen.getByRole("dialog").querySelectorAll<HTMLElement>("button, input, textarea")]
      .filter((el) => el.tabIndex >= 0)
      .map((el) => el.id || el.getAttribute("name") || el.textContent);
    expect(order.indexOf(company.id)).toBeLessThan(order.indexOf("job-title"));
  });

  it("sends the body POST /api/admin/jobs takes, from plain fields", async () => {
    api.createJob.mockImplementation(async (body: object) => ({
      ...JOB,
      ...body,
      id: 99,
    }));
    const { onCreated } = renderCreate();
    expect(
      screen.getByRole("dialog", { name: t("admin:jobs.newJobModalTitle") }),
    ).toBeInTheDocument();
    await pickCompany("בית הנדסה");
    fillJob();
    fireEvent.click(
      screen.getByRole("radio", {
        name: t("admin:jobs.statusLabels.PENDING_APPROVAL"),
      }),
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("admin:jobs.form.featured") }),
    );
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));

    await waitFor(() => expect(api.createJob).toHaveBeenCalledTimes(1));
    expect(api.createJob).toHaveBeenCalledWith({
      company_id: 12,
      title: "מנהל נכסים",
      location: "תל אביב",
      salary_min: 20000,
      salary_max: 26000,
      short_description: "ניהול תיק נכסים מסחרי",
      description: "אחריות מלאה על תיק הנכסים.",
      requirements: [
        { text: "ניסיון בניהול נכסים" },
        { text: "רישיון נהיגה" },
        { text: "אנגלית" },
      ],
      tags: ["רכב צמוד", "קרן השתלמות"],
      status: JobStatus.PENDING_APPROVAL,
      is_featured: true,
    });
    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 99 })),
    );
  });

  it("defaults to published and not featured, with no company chosen among several", async () => {
    renderCreate();
    expect(
      screen.getByRole("radio", { name: t("admin:jobs.statusLabels.PUBLISHED") }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: t("admin:jobs.form.featured") }),
    ).not.toBeChecked();
    const company = await screen.findByRole("button", { name: /^חברה/ });
    expect(company).toHaveAccessibleName(
      `${t("admin:jobs.fields.company")} ${t("admin:jobs.form.companyPlaceholder")}`,
    );
  });

  it("takes the only company when there is one", async () => {
    api.getActiveCompanies.mockResolvedValue({
      items: [COMPANIES[0]],
      next_cursor: null,
    });
    api.createJob.mockImplementation(async (body: object) => ({ ...JOB, ...body }));
    renderCreate();
    expect(
      await screen.findByRole("button", { name: "חברה אקמה נכסים" }),
    ).toBeInTheDocument();
    fillJob();
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));
    await waitFor(() =>
      expect(api.createJob).toHaveBeenCalledWith(
        expect.objectContaining({ company_id: 11 }),
      ),
    );
  });

  it("refuses an empty form: nothing is sent, the company takes focus and reads its error", async () => {
    renderCreate();
    const company = await screen.findByRole("button", { name: /^חברה/ });
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));

    await waitFor(() => expect(company).toHaveFocus());
    expect(company).toHaveAttribute("aria-invalid", "true");
    expect(company).toHaveAccessibleDescription(t("admin:jobs.form.errors.company"));
    const title = field(t("admin:jobs.fields.title"));
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription(t("common:validation.required"));
    expect(field(t("admin:jobs.form.requirements"))).toHaveAccessibleDescription(
      new RegExp(t("common:validation.requirementsMin", { min: 3 })),
    );
    expect(api.createJob).not.toHaveBeenCalled();
  });

  it("focuses the salary maximum, described by why, when it is under the minimum", async () => {
    renderCreate();
    await pickCompany("אקמה נכסים");
    fillJob();
    type(t("admin:jobs.form.salaryMax"), "9000");
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));
    const max = field(t("admin:jobs.form.salaryMax"));
    await waitFor(() => expect(max).toHaveFocus());
    expect(max).toHaveAccessibleDescription(t("admin:jobs.form.errors.salaryOrder"));
    // Fixing the field clears its error at once.
    type(t("admin:jobs.form.salaryMax"), "30000");
    expect(max).not.toBeInvalid();
  });

  it("says when the companies failed to load, and retries", async () => {
    let fail!: (err: unknown) => void;
    api.getActiveCompanies.mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    renderCreate();
    // The dialog opens on the (still loading) picker; then the load fails.
    await waitFor(() => expect(screen.getByRole("button", { name: /^חברה/ })).toHaveFocus());
    fail(http(500));
    const retry = await screen.findByRole("button", { name: t("admin:jobPage.errors.retry") });
    // The focused picker gave way to the retry: focus went with it, not to <body>.
    await waitFor(() => expect(retry).toHaveFocus());
    retry.focus();
    fireEvent.click(retry);
    // The retry gives way to the picker again: focus follows it, not to the dialog.
    const company = await screen.findByRole("button", { name: /^חברה/ });
    await waitFor(() => expect(company).toHaveFocus());
    expect(api.getActiveCompanies).toHaveBeenCalledTimes(2);
  });

  it("puts a 422 under the field it names and focuses it; anything else goes to the caller", async () => {
    api.createJob.mockRejectedValueOnce(
      http(422, [{ loc: ["body", "tags"], msg: "x" }]),
    );
    const { onError } = renderCreate();
    await pickCompany("אקמה נכסים");
    fillJob();
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));
    const tags = field(t("admin:jobs.form.tags"));
    await waitFor(() => expect(tags).toHaveFocus());
    expect(tags).toHaveAccessibleDescription(
      new RegExp(t("admin:jobs.form.errors.rejected")),
    );
    expect(onError).not.toHaveBeenCalled();

    api.createJob.mockRejectedValueOnce(http(500));
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.create") }));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("create"));
  });

  it("asks before dropping what was typed", async () => {
    const { onClose } = renderCreate();
    type(t("admin:jobs.fields.title"), "טיוטה");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(
      await screen.findByRole("dialog", { name: t("common:discardTitle") }),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("editing a job", () => {
  it("opens on the saved values, the company shown, not chosen", () => {
    render(<EditHarness />);
    expect(
      screen.getByRole("dialog", { name: t("admin:jobs.editModalTitle") }),
    ).toBeInTheDocument();
    expect(field(t("admin:jobs.fields.title"))).toHaveValue("מנהל אחזקה");
    expect(field(t("admin:jobs.form.requirements"))).toHaveValue(
      "ניסיון\nרישיון\nאנגלית",
    );
    expect(field(t("admin:jobs.form.tags"))).toHaveValue("רכב");
    expect(field(t("admin:jobs.form.salaryMin"))).toHaveValue("18000");
    expect(screen.getByText("אקמה נכסים")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^חברה/ })).toBeNull();
    expect(
      screen.getByRole("radio", { name: t("admin:jobs.statusLabels.PUBLISHED") }),
    ).toBeChecked();
    expect(api.getActiveCompanies).not.toHaveBeenCalled();
  });

  it("never fetches the job's applications", () => {
    render(<EditHarness />);
    expect(api.getApplications).not.toHaveBeenCalled();
  });

  it("has no approve or reject: that lives on the job page", () => {
    render(
      <EditHarness job={{ ...JOB, status: JobStatus.PENDING_APPROVAL } as JobRead} />,
    );
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: /^אישור|^דחייה/ })).toBeNull();
    expect(
      screen.getByRole("radio", {
        name: t("admin:jobs.statusLabels.PENDING_APPROVAL"),
      }),
    ).toBeChecked();
  });

  it("sends only the fields that changed (PUT is a partial update)", async () => {
    api.updateJob.mockImplementation(async (_id: number, body: object) => ({
      ...JOB,
      ...body,
    }));
    const onSaved = vi.fn();
    render(<EditHarness onSaved={onSaved} />);
    type(t("admin:jobs.fields.location"), "חיפה והקריות");
    fireEvent.click(
      screen.getByRole("checkbox", { name: t("admin:jobs.form.featured") }),
    );
    fireEvent.click(screen.getByRole("button", { name: t("common:save") }));
    await waitFor(() =>
      expect(api.updateJob).toHaveBeenCalledWith(JOB.id, {
        location: "חיפה והקריות",
        is_featured: true,
      }),
    );
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ is_featured: true }),
      ),
    );
  });

  it("says what closing does before it is saved, and sends the status", async () => {
    api.updateJob.mockImplementation(async (_id: number, body: object) => ({
      ...JOB,
      ...body,
    }));
    render(<EditHarness />);
    expect(screen.queryByText(t("admin:jobs.form.statusNotes.close"))).toBeNull();
    fireEvent.click(
      screen.getByRole("radio", { name: t("admin:jobs.statusLabels.CLOSED") }),
    );
    expect(
      screen.getByText(t("admin:jobs.form.statusNotes.close")),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: t("common:save") }));
    await waitFor(() =>
      expect(api.updateJob).toHaveBeenCalledWith(JOB.id, { status: JobStatus.CLOSED }),
    );
  });

  it("keeps Save focusable but inactive on a clean form, and ignores a press", () => {
    render(<EditHarness />);
    const save = screen.getByRole("button", { name: t("common:save") });
    expect(save).toHaveAttribute("aria-disabled", "true");
    expect(save).not.toBeDisabled();
    fireEvent.click(save);
    expect(api.updateJob).not.toHaveBeenCalled();
  });

  it("shows Save as pending while the request is in flight", async () => {
    let resolve!: (j: JobRead) => void;
    api.updateJob.mockImplementation(() => new Promise<JobRead>((r) => (resolve = r)));
    render(<EditHarness />);
    type(t("admin:jobs.fields.title"), "מנהל אחזקה בכיר");
    const save = screen.getByRole("button", { name: t("common:save") });
    fireEvent.click(save);
    await waitFor(() => expect(save).toHaveAttribute("aria-busy", "true"));
    expect(save).not.toHaveAttribute("data-inactive");
    resolve({ ...JOB, title: "מנהל אחזקה בכיר" });
    await waitFor(() => expect(save).not.toHaveAttribute("aria-busy"));
  });

  it("focuses an emptied title, described by its error, and sends nothing", async () => {
    render(<EditHarness />);
    type(t("admin:jobs.fields.title"), " ");
    fireEvent.click(screen.getByRole("button", { name: t("common:save") }));
    const title = field(t("admin:jobs.fields.title"));
    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toHaveAccessibleDescription(t("common:validation.required"));
    expect(api.updateJob).not.toHaveBeenCalled();
  });

  it("deletes after one confirmation, then hands over to the caller", async () => {
    api.deleteJob.mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    render(<EditHarness onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole("button", { name: t("admin:jobs.form.delete") }));
    const confirm = await screen.findByRole("dialog", {
      name: t("admin:jobs.deleteConfirmTitle"),
    });
    fireEvent.click(
      within(confirm).getByRole("button", { name: t("admin:jobs.deleteConfirmYes") }),
    );
    await waitFor(() => expect(api.deleteJob).toHaveBeenCalledWith(JOB.id));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
  });
});
