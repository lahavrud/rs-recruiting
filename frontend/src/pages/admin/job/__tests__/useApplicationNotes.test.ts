import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { noteDraft, resetApplicationNotesCache, setNoteDraft, useApplicationNotes } from "@/pages/admin/job/useApplicationNotes";
import type { ApplicationNoteRead } from "@/types/candidates";

const APP = 5;
const ME = { id: "1", email: "me@example.com" };

function note(id: number, body: string, created = `2026-12-0${id}T10:00:00Z`): ApplicationNoteRead {
  return {
    id,
    application_id: APP,
    author_user_id: 1,
    author_email: ME.email,
    body,
    is_legacy: false,
    created_at: created,
    edited_at: null,
  };
}

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
const bodies = (notes: ApplicationNoteRead[] | null) => notes?.map((n) => n.body);
const axios404 = () => Object.assign(new Error("gone"), { isAxiosError: true, response: { status: 404 } });

async function loaded(notes: ApplicationNoteRead[]) {
  mockList.mockResolvedValueOnce(notes);
  const hook = renderHook(({ id }) => useApplicationNotes(id), { initialProps: { id: APP } });
  await act(flush);
  return hook;
}

describe("useApplicationNotes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetApplicationNotesCache();
  });

  it("loads once per application and serves the cache when the admin comes back", async () => {
    const { result, rerender } = await loaded([note(2, "שני"), note(1, "ראשון")]);
    expect(bodies(result.current.notes)).toEqual(["שני", "ראשון"]);

    mockList.mockResolvedValueOnce([]);
    rerender({ id: 6 });
    await act(flush);
    rerender({ id: APP });
    await act(flush);
    expect(bodies(result.current.notes)).toEqual(["שני", "ראשון"]);
    expect(mockList).toHaveBeenCalledTimes(2);
  });

  it("adds optimistically at the top, then swaps in the saved note", async () => {
    const { result } = await loaded([note(1, "ראשון")]);
    const saved = deferred<ApplicationNoteRead>();
    mockCreate.mockReturnValueOnce(saved.promise);

    let done!: Promise<void>;
    act(() => {
      done = result.current.add("  חדשה  ", ME);
    });
    expect(bodies(result.current.notes)).toEqual(["חדשה", "ראשון"]);
    expect(result.current.notes?.[0].pending).toBe(true);
    expect(mockCreate).toHaveBeenCalledWith(APP, "חדשה");

    await act(async () => {
      saved.resolve(note(9, "חדשה", "2026-12-20T10:00:00Z"));
      await done;
    });
    expect(result.current.notes?.[0].id).toBe(9);
    expect(result.current.notes?.[0].pending).toBeFalsy();
  });

  it("a note saved while the list was reloading is not lost when the list arrives without it", async () => {
    mockList.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useApplicationNotes(APP));
    await act(flush);
    expect(result.current.error).toBeTruthy();

    const list = deferred<ApplicationNoteRead[]>();
    const saved = deferred<ApplicationNoteRead>();
    mockList.mockReturnValueOnce(list.promise);
    mockCreate.mockReturnValueOnce(saved.promise);
    act(() => result.current.reload());
    let done!: Promise<void>;
    act(() => {
      done = result.current.add("new", ME);
    });
    // The server answered the list before it committed the note.
    await act(async () => list.resolve([note(1, "old")]));
    expect(bodies(result.current.notes)).toEqual(["old"]);
    await act(async () => {
      saved.resolve(note(9, "new", "2026-12-20T10:00:00Z"));
      await done;
    });
    expect(bodies(result.current.notes)).toEqual(["new", "old"]);
  });

  it("a failed add takes the note back, rethrows, and keeps the text as a draft", async () => {
    const { result } = await loaded([note(1, "ראשון")]);
    mockCreate.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      await expect(result.current.add("לא נשמרה", ME)).rejects.toThrow("offline");
    });
    expect(bodies(result.current.notes)).toEqual(["ראשון"]);
    expect(noteDraft(APP)).toBe("לא נשמרה");
  });

  it("a successful add clears the matching draft", async () => {
    const { result } = await loaded([]);
    setNoteDraft(APP, "טיוטה");
    mockCreate.mockResolvedValueOnce(note(3, "טיוטה"));
    await act(() => result.current.add("טיוטה", ME));
    expect(noteDraft(APP)).toBeUndefined();
  });

  it("edits optimistically and puts the old text back when the edit fails", async () => {
    const { result } = await loaded([note(1, "לפני")]);
    const answer = deferred<ApplicationNoteRead>();
    mockUpdate.mockReturnValueOnce(answer.promise);

    let done!: Promise<void>;
    act(() => {
      done = result.current.edit(1, "אחרי");
    });
    expect(bodies(result.current.notes)).toEqual(["אחרי"]);
    expect(result.current.notes?.[0].edited_at).not.toBeNull();

    await act(async () => {
      answer.reject(new Error("offline"));
      await expect(done).rejects.toThrow("offline");
    });
    expect(bodies(result.current.notes)).toEqual(["לפני"]);
    expect(result.current.notes?.[0].edited_at).toBeNull();
  });

  it("deletes optimistically and restores the note in its place when the delete fails", async () => {
    const { result } = await loaded([note(3, "ג"), note(2, "ב"), note(1, "א")]);
    const answer = deferred<void>();
    mockDelete.mockReturnValueOnce(answer.promise);

    let done!: Promise<void>;
    act(() => {
      done = result.current.remove(2);
    });
    expect(bodies(result.current.notes)).toEqual(["ג", "א"]);

    await act(async () => {
      answer.reject(new Error("offline"));
      await expect(done).rejects.toThrow("offline");
    });
    expect(bodies(result.current.notes)).toEqual(["ג", "ב", "א"]);
  });

  it("a delete answered 404 (already gone) stays deleted", async () => {
    const { result } = await loaded([note(1, "א")]);
    mockDelete.mockRejectedValueOnce(axios404());
    await act(() => result.current.remove(1));
    expect(result.current.notes).toEqual([]);
  });

  it("an answer that lands after logout is ignored", async () => {
    const late = deferred<ApplicationNoteRead[]>();
    mockList.mockReturnValueOnce(late.promise);
    const { result } = renderHook(() => useApplicationNotes(APP));
    act(() => resetApplicationNotesCache());
    await act(async () => late.resolve([note(1, "של מישהו אחר")]));
    expect(result.current.notes).toBeNull();
  });
});
