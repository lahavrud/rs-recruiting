import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";

import HistoryList, { StatusChange } from "../patterns/HistoryList";
import { historyLabelKey, parseStatusChange } from "../patterns/historyUtils";

const label = (status: string) => i18n.t(`admin:workspace.status.${status}`);

const state = (events: Parameters<typeof HistoryList>[0]["history"]["events"]) => ({
  events,
  error: false,
  moreError: false,
  hasMore: false,
  isLoadingMore: false,
  loadMore: vi.fn(),
  reload: vi.fn(),
});

describe("StatusChange", () => {
  it("draws a FROM->TO move as the two stage words in their hues, and says it as one sentence", () => {
    render(<StatusChange detail="PENDING_ADMIN_REVIEW->PENDING_CONTACT" />);
    const from = screen.getByText(label("PENDING_ADMIN_REVIEW"), { selector: "span[class]" });
    expect(from).toHaveClass("text-stage-new-text");
    expect(from.className).not.toMatch(/rounded-full|bg-/);
    expect(screen.getByText(label("PENDING_CONTACT"), { selector: "span[class]" })).toHaveClass("text-stage-contact-text");
    expect(
      screen.getByText(i18n.t("admin:history.move", { from: label("PENDING_ADMIN_REVIEW"), to: label("PENDING_CONTACT") })),
    ).toHaveClass("sr-only");
  });

  it("shows only the new status for a legacy cascade detail", () => {
    render(<StatusChange detail="JOB_CLOSED (cascade, job 7)" />);
    expect(screen.getByText(label("JOB_CLOSED"), { selector: "span[class]" })).toBeInTheDocument();
    expect(screen.queryByText("←")).not.toBeInTheDocument();
    expect(screen.queryByText(/cascade/)).not.toBeInTheDocument();
  });

  it("says when the move sent the candidate no email (an undo)", () => {
    render(<StatusChange detail="PENDING_ADMIN_REVIEW->REJECTED_BY_ADMIN (no email)" />);
    expect(screen.getByText(i18n.t("admin:history.noEmail"))).toBeInTheDocument();
  });
});

describe("historyUtils", () => {
  it("parses a move, a legacy cascade and a skipped email", () => {
    expect(parseStatusChange("OFFER->JOB_CLOSED")).toEqual({ from: "OFFER", to: "JOB_CLOSED", noEmail: false });
    expect(parseStatusChange("JOB_CLOSED (cascade, job 7)")).toEqual({ from: null, to: "JOB_CLOSED", noEmail: false });
    expect(parseStatusChange("A->B (no email)")).toEqual({ from: "A", to: "B", noEmail: true });
  });

  it("words a push-match create apart from a plain one, the application's notes, and an unknown action still reads", () => {
    expect(historyLabelKey({ action: "application.create", detail: "source=push_match" })).toMatch(/applicationPushed$/);
    expect(historyLabelKey({ action: "application.create", detail: null })).toMatch(/applicationCreated$/);
    expect(historyLabelKey({ action: "application.submitted" })).toMatch(/applicationCreated$/);
    expect(historyLabelKey({ action: "application.note_create" })).toMatch(/noteAdded$/);
    expect(historyLabelKey({ action: "zzz", detail: null })).toMatch(/unknown$/);
  });

  it("has a sentence for every action it names, with no gendered slash forms", () => {
    const actions = i18n.t("admin:history.actions", { returnObjects: true }) as Record<string, string>;
    for (const text of Object.values(actions)) expect(text).not.toMatch(/\/ה|\/ת/);
    for (const action of ["application.edit", "application.pushed_by_admin", "application.note_update", "application.note_delete"]) {
      expect(i18n.exists(historyLabelKey({ action }))).toBe(true);
    }
  });
});

describe("HistoryList", () => {
  it("lists each event with its job, what happened and the date", () => {
    render(
      <HistoryList
        history={state([
          { id: 1, action: "application.status_change", detail: "PENDING_CONTACT->IN_ADMIN_REVIEW", created_at: "2026-12-01T08:00:00Z", job_title: "Facilities Manager." },
          { id: 2, action: "application.edit", detail: null, created_at: "2026-11-30T08:00:00Z" },
        ])}
      />,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // dir="auto" on an inline span inside the row's line, never on the line itself (it would jump to the left edge).
    const title = screen.getByText("Facilities Manager.");
    expect(title.tagName).toBe("SPAN");
    expect(title).toHaveAttribute("dir", "auto");
    expect(title.parentElement?.tagName).toBe("P");
    expect(title.parentElement).not.toHaveAttribute("dir");
    expect(screen.getByText(i18n.t("admin:history.actions.applicationEdited"))).toBeInTheDocument();
  });

  it("says when nothing happened yet, and when the history failed", () => {
    const { rerender } = render(<HistoryList history={state([])} />);
    expect(screen.getByText(i18n.t("admin:history.empty"))).toBeInTheDocument();
    const failed = { ...state(null), error: true };
    rerender(<HistoryList history={failed} />);
    expect(screen.getByRole("alert")).toHaveTextContent(i18n.t("admin:history.error"));
    fireEvent.click(screen.getByRole("button", { name: i18n.t("admin:retry") }));
    expect(failed.reload).toHaveBeenCalledOnce();
  });
});
