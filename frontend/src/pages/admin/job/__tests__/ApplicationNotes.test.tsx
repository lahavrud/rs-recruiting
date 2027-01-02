import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import ApplicationNotes from "@/pages/admin/job/components/ApplicationNotes";
import { resetApplicationNotesCache } from "@/pages/admin/job/useApplicationNotes";
import type { ApplicationNoteRead } from "@/types/candidates";

const { mockList, mockCreate, mockUpdate, mockDelete } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockCreate: vi.fn(),
  mockUpdate: vi.fn(),
  mockDelete: vi.fn(),
}));
vi.mock("@/services/adminApplications", () => ({
  getApplicationNotes: mockList,
  createApplicationNote: mockCreate,
  updateApplicationNote: mockUpdate,
  deleteApplicationNote: mockDelete,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "1", email: "me@example.com", role: "ADMIN" } }) }));

const APP = 5;
const t = (key: string, opts?: Record<string, unknown>) => i18n.t(`admin:jobPage.notes.${key}`, opts);
/** The confirmation is held this long before the composer closes (ActionButton's HOLD_MS, plus room). */
const HOLD_WAIT = { timeout: 3000 };

function note(id: number, body: string, extra: Partial<ApplicationNoteRead> = {}): ApplicationNoteRead {
  return {
    id,
    application_id: APP,
    author_user_id: 1,
    author_email: "me@example.com",
    body,
    is_legacy: false,
    created_at: new Date().toISOString(),
    edited_at: null,
    ...extra,
  };
}

/** A real press: the pointer goes down first, so ActionButton's arming delay does not apply. */
function press(el: HTMLElement) {
  fireEvent.pointerDown(el);
  fireEvent.click(el);
}

async function renderNotes(notes: ApplicationNoteRead[]) {
  mockList.mockResolvedValueOnce(notes);
  render(<ApplicationNotes appId={APP} />);
  await waitFor(() => expect(mockList).toHaveBeenCalled());
}

function openComposer() {
  press(screen.getByRole("button", { name: t("add") }));
  return screen.getByRole("textbox", { name: t("field") });
}

const scrolled = vi.fn();

describe("ApplicationNotes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApplicationNotesCache();
    Element.prototype.scrollIntoView = scrolled;
  });

  it("with no notes shows one quiet line beside the +", async () => {
    await renderNotes([]);
    expect(await screen.findByText(t("empty"))).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("add") })).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("adds a note: the + opens the composer, the save confirms on the button, then the composer closes", async () => {
    await renderNotes([]);
    await screen.findByText(t("empty"));
    mockCreate.mockResolvedValueOnce(note(7, "שיחה טובה\nלחזור אליה ביום ראשון"));

    const field = openComposer();
    const save = screen.getByRole("button", { name: t("save") });
    expect(save).toBeDisabled();
    fireEvent.change(field, { target: { value: "שיחה טובה\nלחזור אליה ביום ראשון" } });
    press(save);

    expect(mockCreate).toHaveBeenCalledWith(APP, "שיחה טובה\nלחזור אליה ביום ראשון");
    expect(await screen.findByRole("button", { name: t("saved") })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: t("label") });
    // Line breaks are kept as written.
    expect(within(list).getByText(/שיחה טובה/).textContent).toBe("שיחה טובה\nלחזור אליה ביום ראשון");
    expect(within(list).getByText(t("me"))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull(), HOLD_WAIT);
  });

  it("a failed save keeps the text, says so and offers to try again", async () => {
    await renderNotes([]);
    await screen.findByText(t("empty"));
    mockCreate.mockRejectedValueOnce(new Error("offline"));

    const field = openComposer();
    fireEvent.change(field, { target: { value: "לא ללכת לאיבוד" } });
    press(screen.getByRole("button", { name: t("save") }));

    expect(await screen.findByRole("alert")).toHaveTextContent(t("errors.saveFailed"));
    expect(screen.getByRole("textbox", { name: t("field") })).toHaveValue("לא ללכת לאיבוד");
    // The message opens under the buttons, so the composer is brought into view with it.
    await waitFor(() => expect(scrolled).toHaveBeenCalled());
    // The optimistic note is gone again.
    expect(screen.queryByRole("article")).toBeNull();

    mockCreate.mockResolvedValueOnce(note(8, "לא ללכת לאיבוד"));
    press(screen.getByRole("button", { name: i18n.t("admin:retry") }));
    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("button", { name: t("saved") })).toBeInTheDocument();
  });

  it("offers edit and delete on the admin's own notes only, never on the legacy note", async () => {
    await renderNotes([
      note(3, "שלי"),
      note(2, "של מישהו אחר", { author_user_id: 2, author_email: "dana@example.com" }),
      note(1, "מהשדה הישן", { is_legacy: true }),
      // Same email as the signed-in admin, another account: ownership is by id, not email.
      note(5, "אותו אימייל, משתמש אחר", { author_user_id: 2 }),
    ]);
    const items = await screen.findAllByRole("article");
    expect(items).toHaveLength(4);
    const [mine, other, legacy, sameEmail] = items;
    expect(within(sameEmail).queryByRole("button")).toBeNull();
    expect(within(mine).getByRole("button", { name: t("edit") })).toBeInTheDocument();
    expect(within(mine).getByRole("button", { name: t("delete") })).toBeInTheDocument();
    expect(within(other).queryByRole("button")).toBeNull();
    expect(within(other).getByText("dana")).toBeInTheDocument();
    expect(within(legacy).queryByRole("button")).toBeNull();
    expect(within(legacy).getByText(t("legacy"))).toBeInTheDocument();
  });

  it("the delete sits at the card's end edge, so its tip opens inward (a tip past the edge scrolled the page sideways)", async () => {
    await renderNotes([note(3, "שלי")]);
    const tip = (name: string) => screen.getByRole("button", { name }).querySelector("span[aria-hidden='true']");
    await screen.findByRole("article");
    expect(tip(t("delete"))).toHaveClass("end-0");
    expect(tip(t("edit"))).not.toHaveClass("end-0");
  });

  it("marks an edited note", async () => {
    await renderNotes([note(1, "תוקן", { edited_at: new Date().toISOString() })]);
    expect(await screen.findByText(t("edited"))).toBeInTheDocument();
  });

  it("edits in place: the saved text replaces the old one", async () => {
    await renderNotes([note(1, "לפני")]);
    press(await screen.findByRole("button", { name: t("edit") }));
    const field = screen.getByRole("textbox", { name: t("field") });
    expect(field).toHaveValue("לפני");
    // Saving the same text is not offered.
    expect(screen.getByRole("button", { name: t("save") })).toBeDisabled();

    mockUpdate.mockResolvedValueOnce(note(1, "אחרי", { edited_at: new Date().toISOString() }));
    fireEvent.change(field, { target: { value: "אחרי" } });
    press(screen.getByRole("button", { name: t("save") }));
    expect(mockUpdate).toHaveBeenCalledWith(APP, 1, "אחרי");
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull(), HOLD_WAIT);
    expect(screen.getByText("אחרי")).toBeInTheDocument();
    expect(screen.getByText(t("edited"))).toBeInTheDocument();
  });

  it("deletes after a confirmation, and brings the note back with a message when the delete fails", async () => {
    await renderNotes([note(1, "למחיקה")]);
    press(await screen.findByRole("button", { name: t("delete") }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(t("deleteTitle"));
    expect(mockDelete).not.toHaveBeenCalled();

    mockDelete.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(dialog).getByRole("button", { name: t("deleteConfirm") }));
    expect(mockDelete).toHaveBeenCalledWith(APP, 1);
    expect(await screen.findByRole("alert")).toHaveTextContent(t("errors.deleteFailed"));
    expect(screen.getByText("למחיקה")).toBeInTheDocument();
    await waitFor(() => expect(scrolled).toHaveBeenCalled());

    mockDelete.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole("button", { name: i18n.t("admin:retry") }));
    await waitFor(() => expect(screen.queryByText("למחיקה")).toBeNull());
  });

  it("shows a count only near the limit, and refuses a note over it", async () => {
    await renderNotes([]);
    await screen.findByText(t("empty"));
    const field = openComposer();
    fireEvent.change(field, { target: { value: "א".repeat(100) } });
    expect(screen.queryByText(/מתוך/)).toBeNull();

    fireEvent.change(field, { target: { value: "א".repeat(3700) } });
    expect(screen.getByText(/3,700 מתוך 4,000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("save") })).toBeEnabled();

    fireEvent.change(field, { target: { value: "א".repeat(4001) } });
    expect(screen.getByText(/4,001 מתוך 4,000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("save") })).toBeDisabled();

    // Counted as the backend counts: an emoji is one character, not two UTF-16 units.
    fireEvent.change(field, { target: { value: "😀".repeat(4000) } });
    expect(screen.getByText(/4,000 מתוך 4,000/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: t("save") })).toBeEnabled();
  });

  it("the text cannot change while the save is in flight or confirmed", async () => {
    await renderNotes([]);
    await screen.findByText(t("empty"));
    let answer!: (n: ApplicationNoteRead) => void;
    mockCreate.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const field = openComposer();
    fireEvent.change(field, { target: { value: "נשלחה" } });
    press(screen.getByRole("button", { name: t("save") }));
    expect(field).toHaveAttribute("readonly");
    answer(note(4, "נשלחה"));
    expect(await screen.findByRole("button", { name: t("saved") })).toBeInTheDocument();
    expect(field).toHaveAttribute("readonly");
  });
});
