import { useState } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobDialog from "@/pages/admin/components/JobDialog";
import type { JobRead } from "@/types/jobs";

const { mockUpdateJob } = vi.hoisted(() => ({ mockUpdateJob: vi.fn() }));
vi.mock("@/services/adminJobs", () => ({ updateJob: mockUpdateJob }));

const JOB = {
  id: 1,
  title: "מנהל מתקנים",
  short_description: "תיאור קצר",
  description: "תיאור מלא של המשרה",
  requirements: [{ text: "ניסיון" }, { text: "רישיון" }, { text: "אנגלית" }],
  tags: [],
  is_featured: false,
  location: "תל אביב",
  salary_min: 10000,
  salary_max: 20000,
  status: "PUBLISHED",
} as unknown as JobRead;

function Harness() {
  const [job, setJob] = useState<JobRead>(JOB);
  return (
    <MemoryRouter>
      <JobDialog job={job} onClose={vi.fn()} onSaved={setJob} onError={vi.fn()} onDelete={vi.fn()} />
    </MemoryRouter>
  );
}

describe("JobDialog save", () => {
  beforeAll(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  });

  it("keeps focus on Save (inside the dialog) after a keyboard save", async () => {
    mockUpdateJob.mockImplementation(async (_id: number, p: object) => ({ ...JOB, ...p }));
    render(<Harness />);
    const dialog = await screen.findByRole("dialog");
    const title = screen.getByDisplayValue("מנהל מתקנים");
    fireEvent.change(title, { target: { value: "מנהל מתקנים בכיר" } });

    const save = screen.getByRole("button", { name: "שמירה" });
    save.focus();
    fireEvent.click(save); // Enter on a button is a click

    await waitFor(() => expect(mockUpdateJob).toHaveBeenCalledTimes(1));
    // Clean again: Save looks and reads as disabled, but still holds focus.
    await waitFor(() => expect(save).toHaveAttribute("aria-disabled", "true"));
    expect(save).not.toBeDisabled();
    expect(save).toHaveFocus();
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    // A clean form ignores another press.
    fireEvent.click(save); // Enter on a button is a click
    expect(mockUpdateJob).toHaveBeenCalledTimes(1);
  });

  it("does not save a clean form on Ctrl+Enter", async () => {
    mockUpdateJob.mockReset();
    mockUpdateJob.mockImplementation(async (_id: number, p: object) => ({ ...JOB, ...p }));
    render(<Harness />);
    const title = await screen.findByDisplayValue("מנהל מתקנים");
    const chord = () => fireEvent.keyDown(screen.getByDisplayValue("תל אביב"), { key: "Enter", ctrlKey: true });
    chord();
    // Control: the same chord on a dirty form does save, so the handler is reached.
    fireEvent.change(title, { target: { value: "מנהל מתקנים בכיר" } });
    expect(mockUpdateJob).not.toHaveBeenCalled();
    chord();
    await waitFor(() => expect(mockUpdateJob).toHaveBeenCalledTimes(1));
  });

  it("shows Save as pending, not inactive, while the request is in flight", async () => {
    let resolve!: (j: JobRead) => void;
    mockUpdateJob.mockReset();
    mockUpdateJob.mockImplementation(() => new Promise<JobRead>((r) => (resolve = r)));
    render(<Harness />);
    const title = await screen.findByDisplayValue("מנהל מתקנים");
    expect(screen.getByRole("button", { name: "שמירה" })).toHaveAttribute("data-inactive");
    fireEvent.change(title, { target: { value: "מנהל מתקנים בכיר" } });
    const save = screen.getByRole("button", { name: "שמירה" });
    expect(save).not.toHaveAttribute("data-inactive");
    fireEvent.click(save);
    const saving = await screen.findByRole("button", { name: "שומר…" });
    expect(saving).toHaveAttribute("data-pending");
    expect(saving).toHaveAttribute("aria-busy", "true");
    expect(saving).not.toHaveAttribute("data-inactive");
    resolve({ ...JOB, title: "מנהל מתקנים בכיר" });
    await waitFor(() => expect(screen.getByRole("button", { name: "שמירה" })).toHaveAttribute("data-inactive"));
  });
});
