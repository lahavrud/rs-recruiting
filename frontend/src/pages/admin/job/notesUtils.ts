import axios from "axios";

import type { ApplicationNoteRead } from "@/types/candidates";
import { formatDate, formatTimeAgo } from "@/utils/formatDate";

/** The backend's limit on a note's (stripped) body, `NOTE_MAX_LENGTH` in `schemas/application_notes.py`. */
export const NOTE_MAX_LENGTH = 4000;
/** The composer shows a count only from here on. */
export const NOTE_COUNT_FROM = 3600;

const DAY_MS = 86_400_000;
/** Newer than this reads as "3 hours ago"; older as a short date. */
const RELATIVE_DAYS = 7;

/** A note as the job page holds it: `pending` while an add or edit has not been answered yet. */
export interface NoteView extends ApplicationNoteRead {
  pending?: boolean;
  /** A new note keeps the key it was drawn with once the server gives it an id, so it does not re-enter. */
  clientKey?: string;
}

/**
 * Length as the backend counts it: Python's `len` of the stripped text counts
 * code points, so an emoji is one character, not two UTF-16 units.
 */
export function noteLength(text: string): number {
  return [...text.trim()].length;
}

/** The note was written by the signed-in admin (the token's `sub` is a string). */
export function isMine(note: ApplicationNoteRead, userId: string | undefined): boolean {
  return userId != null && note.author_user_id != null && String(note.author_user_id) === userId;
}

/**
 * Can be edited and deleted here: the admin's own notes only, and never the
 * legacy row. The backend mirrors `application.admin_notes` into that row
 * (the status endpoint still accepts `admin_notes`), so an edit here could be
 * overwritten there.
 */
export function canChange(note: NoteView, userId: string | undefined): boolean {
  return !note.pending && !note.is_legacy && note.id > 0 && isMine(note, userId);
}

/** "dana" from "dana@example.com". */
export function emailName(email: string): string {
  const at = email.indexOf("@");
  return at > 0 ? email.slice(0, at) : email;
}

/**
 * Who wrote a note, as every notes list names them (the job page's and the person page's): the
 * signed-in admin's own is "אני", another admin's is the name part of their email, a legacy note
 * (carried over from the old notes field) names no one, because the migration leaves its author
 * unknown whenever there was more than one admin, and otherwise the author's account is gone.
 */
export function noteAuthorLabel(
  note: Pick<ApplicationNoteRead, "author_email" | "is_legacy">,
  mine: boolean,
  t: (key: string) => string,
): string | null {
  if (mine) return t("admin:jobPage.notes.me");
  if (note.author_email) return emailName(note.author_email);
  return note.is_legacy ? null : t("admin:jobPage.notes.formerAdmin");
}

/** Recent notes read relative ("לפני 3 שעות"), older ones as a short date. */
export function noteWhen(iso: string, now = Date.now()): string {
  return now - new Date(iso).getTime() < RELATIVE_DAYS * DAY_MS ? formatTimeAgo(iso) : formatDate(iso);
}

/** Newest first, as the backend orders them (created_at, then id, descending). */
export function byNewest(a: ApplicationNoteRead, b: ApplicationNoteRead): number {
  return b.created_at.localeCompare(a.created_at) || b.id - a.id;
}

/** i18n key under `jobPage.notes.errors` for a failed note request. Never the raw `detail`. */
export function noteErrorKeyFor(err: unknown, action: "save" | "delete"): string {
  const status = axios.isAxiosError(err) ? err.response?.status : undefined;
  if (status === 404) return "notFound";
  if (status === 422) return "invalid";
  if (status === 429) return "tooMany";
  return action === "delete" ? "deleteFailed" : "saveFailed";
}

export function isNoteRetryable(errorKey: string): boolean {
  return errorKey === "saveFailed" || errorKey === "deleteFailed" || errorKey === "tooMany";
}
