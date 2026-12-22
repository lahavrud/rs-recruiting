import { useCallback, useEffect, useSyncExternalStore } from "react";

import axios from "axios";

import {
  createApplicationNote,
  deleteApplicationNote,
  getApplicationNotes,
  updateApplicationNote,
} from "@/services/adminApplications";

import { byNewest, type NoteView } from "./notesUtils";

/**
 * The notes of each application, kept per application for the session: going
 * back to a candidate shows their notes at once, with no new request. Adds,
 * edits and deletes change the list before the server answers and put it back
 * if the request fails (the caller then says so; the hook rethrows). Cleared on
 * logout, like the job counts.
 */
interface Entry {
  notes: NoteView[] | null;
  error: unknown;
}

const EMPTY: Entry = { notes: null, error: null };
const cache = new Map<number, Entry>();
const inFlight = new Set<number>();
/** Applications changed while their list was loading: that answer may predate the change, so load again. */
const stale = new Set<number>();
/** Bumped on reset: an answer from before it is dropped. */
let generation = 0;
/** Optimistic notes get negative ids until the server answers. */
let tempIds = 0;
const listeners = new Set<() => void>();
/**
 * What the admin is writing in an application's composer, kept across
 * candidate switches. A save that fails after its composer has gone puts its
 * text back here, so it is never lost.
 */
const drafts = new Map<number, string>();

export function noteDraft(appId: number): string | undefined {
  return drafts.get(appId);
}

export function setNoteDraft(appId: number, text: string): void {
  if (text) drafts.set(appId, text);
  else drafts.delete(appId);
}

function set(appId: number, next: Entry) {
  cache.set(appId, next);
  listeners.forEach((l) => l());
}

/** Change the loaded list of an application; a list that is not loaded is left alone. */
function patch(appId: number, change: (notes: NoteView[]) => NoteView[]) {
  const entry = cache.get(appId);
  if (entry?.notes) set(appId, { ...entry, notes: change(entry.notes) });
}

function fetchNotes(appId: number): void {
  if (inFlight.has(appId)) return;
  const mine = generation;
  inFlight.add(appId);
  getApplicationNotes(appId)
    .then((notes) => {
      if (mine === generation) set(appId, { notes, error: null });
    })
    .catch((error: unknown) => {
      if (mine === generation) set(appId, { notes: null, error });
    })
    .finally(() => {
      if (mine !== generation) return;
      inFlight.delete(appId);
      if (stale.delete(appId)) fetchNotes(appId);
    });
}

/** Load once per application; a cached list is not fetched again. */
function load(appId: number) {
  if (!cache.get(appId)?.notes) fetchNotes(appId);
}

/** Forget every application's notes (logout, tests). Requests in flight are ignored when they land. */
export function resetApplicationNotesCache(): void {
  generation += 1;
  inFlight.clear();
  stale.clear();
  drafts.clear();
  cache.clear();
  listeners.forEach((l) => l());
}

export interface NoteAuthor {
  /** The token's `sub`. */
  id: string;
  email: string;
}

/**
 * The saved note takes its optimistic copy's place. With no copy (the list
 * arrived while the save was in flight, without it) it is inserted in order,
 * unless the list already has it.
 */
function placeSaved(notes: NoteView[], tempId: number, saved: NoteView): NoteView[] {
  if (notes.some((n) => n.id === tempId)) return notes.map((n) => (n.id === tempId ? { ...saved, clientKey: n.clientKey } : n));
  if (notes.some((n) => n.id === saved.id)) return notes;
  return [saved, ...notes].sort(byNewest);
}

async function add(appId: number, body: string, author: NoteAuthor | null): Promise<void> {
  const mine = generation;
  const tempId = -++tempIds;
  const text = body.trim();
  patch(appId, (notes) => [
    {
      id: tempId,
      application_id: appId,
      author_user_id: author ? Number(author.id) : null,
      author_email: author?.email ?? null,
      body: text,
      is_legacy: false,
      created_at: new Date().toISOString(),
      edited_at: null,
      pending: true,
      clientKey: `new-${tempId}`,
    },
    ...notes,
  ]);
  let saved: NoteView;
  try {
    saved = await createApplicationNote(appId, text);
  } catch (err) {
    if (mine === generation) {
      patch(appId, (notes) => notes.filter((n) => n.id !== tempId));
      if (!drafts.has(appId)) drafts.set(appId, body);
    }
    throw err;
  }
  if (mine !== generation) return;
  if (drafts.get(appId)?.trim() === text) drafts.delete(appId);
  if (cache.get(appId)?.notes) patch(appId, (notes) => placeSaved(notes, tempId, saved));
  // Added before the list arrived (or after it failed): load it again, the new note included.
  else if (inFlight.has(appId)) stale.add(appId);
  else fetchNotes(appId);
}

async function edit(appId: number, noteId: number, body: string): Promise<void> {
  const mine = generation;
  const before = cache.get(appId)?.notes?.find((n) => n.id === noteId);
  const text = body.trim();
  if (before && before.body === text) return;
  patch(appId, (notes) =>
    notes.map((n) => (n.id === noteId ? { ...n, body: text, edited_at: new Date().toISOString(), pending: true } : n)),
  );
  try {
    const saved = await updateApplicationNote(appId, noteId, text);
    if (mine === generation) patch(appId, (notes) => notes.map((n) => (n.id === noteId ? { ...saved, clientKey: n.clientKey } : n)));
  } catch (err) {
    if (mine === generation && before) patch(appId, (notes) => notes.map((n) => (n.id === noteId ? before : n)));
    throw err;
  }
}

async function remove(appId: number, noteId: number): Promise<void> {
  const mine = generation;
  const before = cache.get(appId)?.notes?.find((n) => n.id === noteId);
  patch(appId, (notes) => notes.filter((n) => n.id !== noteId));
  try {
    await deleteApplicationNote(appId, noteId);
  } catch (err) {
    // Already gone (deleted elsewhere): what the admin asked for is true, so it stays gone.
    if (axios.isAxiosError(err) && err.response?.status === 404) return;
    if (mine === generation && before) patch(appId, (notes) => [...notes, before].sort(byNewest));
    throw err;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** One application's notes, newest first, and the changes to them. `notes` is null until loaded. */
export function useApplicationNotes(appId: number) {
  const entry = useSyncExternalStore(
    subscribe,
    () => cache.get(appId) ?? EMPTY,
    () => cache.get(appId) ?? EMPTY,
  );
  useEffect(() => load(appId), [appId]);
  return {
    notes: entry.notes,
    loading: entry.notes == null && entry.error == null,
    error: entry.notes ? null : entry.error,
    reload: useCallback(() => fetchNotes(appId), [appId]),
    add: useCallback((body: string, author: NoteAuthor | null) => add(appId, body, author), [appId]),
    edit: useCallback((noteId: number, body: string) => edit(appId, noteId, body), [appId]),
    remove: useCallback((noteId: number) => remove(appId, noteId), [appId]),
  };
}
