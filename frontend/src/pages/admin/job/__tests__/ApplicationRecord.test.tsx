import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ApplicationRecord from "@/pages/admin/job/components/ApplicationRecord";
import { resetApplicationNotesCache } from "@/pages/admin/job/useApplicationNotes";
import type { ApplicationWithDetails } from "@/types/candidates";

const { mockNotes, mockActivity } = vi.hoisted(() => ({ mockNotes: vi.fn(), mockActivity: vi.fn() }));
vi.mock("@/services/adminApplications", () => ({
  getApplicationNotes: mockNotes,
  getApplicationActivity: mockActivity,
  createApplicationNote: vi.fn(),
  updateApplicationNote: vi.fn(),
  deleteApplicationNote: vi.fn(),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "me@example.com", role: "ADMIN" } }) }));

const app = { id: 5 } as ApplicationWithDetails;
const row = (id: number, action: string, detail: string | null) => ({
  id,
  action,
  detail,
  actor_user_id: 1,
  target_type: "Application",
  target_id: 5,
  ip_address: null,
  created_at: "2026-12-01T08:00:00Z",
});

beforeEach(() => {
  resetApplicationNotesCache();
  mockNotes.mockResolvedValue([]);
  mockActivity.mockReset();
});

describe("ApplicationRecord history", () => {
  it("opens the application's history in the person page's rows, in impersonal Hebrew", async () => {
    mockActivity.mockResolvedValue({
      items: [row(3, "application.status_change", "PENDING_ADMIN_REVIEW->PENDING_CONTACT"), row(2, "application.edit", null), row(-5, "application.submitted", null)],
      next_cursor: null,
    });
    render(<ApplicationRecord app={app} />);
    const toggle = screen.getByRole("button", { name: i18n.t("admin:jobPage.history.show") });
    expect(mockActivity).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    expect(await screen.findByText(i18n.t("admin:history.actions.applicationEdited"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("admin:history.actions.applicationCreated"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("admin:workspace.status.PENDING_CONTACT"), { selector: "span[class]" })).toHaveClass("text-stage-contact-text");
    expect(mockActivity).toHaveBeenCalledWith(5, { cursor: null, limit: 50 }, expect.any(AbortSignal));
    expect(screen.queryByText(/\/ה/)).toBeNull();
    expect(screen.getByRole("button", { name: i18n.t("admin:jobPage.history.hide") })).toHaveAttribute("aria-expanded", "true");
  });

  it("loads more of a long history and keeps what is listed when that fails", async () => {
    mockActivity
      .mockResolvedValueOnce({ items: [row(3, "application.note_create", null)], next_cursor: "c1" })
      .mockRejectedValueOnce(new Error("offline"));
    render(<ApplicationRecord app={app} />);
    fireEvent.click(screen.getByRole("button", { name: i18n.t("admin:jobPage.history.show") }));
    fireEvent.click(await screen.findByRole("button", { name: i18n.t("admin:history.more") }));
    expect(await screen.findByText(i18n.t("admin:history.moreError"))).toBeInTheDocument();
    expect(screen.getByText(i18n.t("admin:history.actions.noteAdded"))).toBeInTheDocument();
  });
});
