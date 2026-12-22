import { useId, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { FADE, SETTLE } from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { buttonClass } from "@/components/ui/interaction";
import { useAuth } from "@/hooks/useAuth";

import { useAnnounce } from "../announce";
import { canChange, isMine, noteErrorKeyFor } from "../notesUtils";
import { noteDraft, setNoteDraft, useApplicationNotes } from "../useApplicationNotes";
import { Tip } from "./ContactIcons";
import NoteComposer from "./NoteComposer";
import NoteItem from "./NoteItem";

/**
 * The admin's notes on this application, newest first. A circled + opens the
 * composer; with no notes the + sits beside one quiet line. A new note enters
 * calmly at the top. The admin's own notes can be edited in place and deleted
 * behind a confirmation: the server deletes for good, and on this page a
 * confirmation guards what cannot be taken back (undo is kept for moves the
 * server can reverse). A failed change puts the note back and says so there.
 */
export default function ApplicationNotes({ appId }: { appId: number }) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const { user } = useAuth();
  const announce = useAnnounce();
  const composerId = useId();
  const { notes, loading, error, reload, add, edit, remove } = useApplicationNotes(appId);
  // A draft left from an earlier visit (or a save that failed after its composer closed) reopens it.
  const [composing, setComposing] = useState(() => noteDraft(appId) != null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [deleteFailure, setDeleteFailure] = useState<{ id: number; code: string } | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);

  const author = user ? { id: user.id, email: user.email } : null;
  const count = notes?.length ?? 0;
  const enter = reduced ? { opacity: 0 } : { opacity: 0, height: 0 };
  const shown = { opacity: 1, height: "auto" };
  const transition = reduced ? FADE : SETTLE;

  function openComposer() {
    if (composing) {
      document.getElementById(composerId)?.querySelector("textarea")?.focus();
      return;
    }
    setComposing(true);
  }
  /** Cancel drops the draft; after a save the store has already cleared the draft it saved. */
  function closeComposer(discard: boolean) {
    if (discard) setNoteDraft(appId, "");
    setComposing(false);
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  }

  async function confirmDelete(noteId: number) {
    setConfirmId(null);
    setDeleteFailure(null);
    announce("");
    // The dialog gives focus back to the delete button, which is leaving with its note.
    setTimeout(() => addButton.current?.focus({ preventScroll: true }), 0);
    try {
      await remove(noteId);
      announce(t("admin:jobPage.notes.deleted"));
    } catch (err) {
      setDeleteFailure({ id: noteId, code: noteErrorKeyFor(err, "delete") });
    }
  }

  return (
    <div>
      <div className="flex min-h-10 items-center gap-1">
        <button
          ref={addButton}
          type="button"
          aria-label={t("admin:jobPage.notes.add")}
          aria-expanded={composing}
          aria-controls={composing ? composerId : undefined}
          onClick={openComposer}
          className={`${buttonClass({ variant: "quiet", size: "icon" })} group relative -ms-2.5`}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[22px] fill-none stroke-current stroke-[1.5]" strokeLinecap="round">
            <circle cx="12" cy="12" r="9.25" />
            <path d="M12 8v8M8 12h8" />
          </svg>
          {/* Hidden while the composer is open: a touch leaves the + hovered, and the tip would cover the field. */}
          {!composing && <Tip label={t("admin:jobPage.notes.add")} align="start" />}
        </button>
        <h2 className={count > 0 || composing ? "text-[15px] font-medium text-admin-text" : "sr-only"}>
          {t("admin:jobPage.notes.label")}
        </h2>
        {notes && count === 0 && !composing && (
          <p className="text-[15px] text-admin-muted">{t("admin:jobPage.notes.empty")}</p>
        )}
        {error != null && !loading && (
          <p role="alert" className="flex flex-wrap items-center gap-x-3 text-[15px] text-admin-muted">
            <span>{t("admin:jobPage.notes.loadError")}</span>
            <Button type="button" variant="link" size="control-sm" onClick={reload}>
              {t("admin:jobPage.notes.errors.retry")}
            </Button>
          </p>
        )}
      </div>

      <AnimatePresence initial={false}>
        {composing && (
          <motion.div
            key="composer"
            initial={enter}
            animate={shown}
            exit={enter}
            transition={transition}
            // Once open, bring the whole composer (its buttons too) into view; on a phone, clear of the action bar.
            onAnimationComplete={(def) => {
              if ((def as { opacity?: number }).opacity === 1) document.getElementById(composerId)?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
            }}
            className="overflow-hidden"
          >
            <NoteComposer
              id={composerId}
              // Read when the composer mounts (each time it opens).
              initial={noteDraft(appId)}
              onChange={(text) => setNoteDraft(appId, text)}
              onSave={(body) => add(body, author)}
              onDone={() => closeComposer(false)}
              onCancel={() => closeComposer(true)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mounted with the list, so notes already there (cached, or just loaded) do not animate in. */}
      {notes && (
        <ul aria-label={t("admin:jobPage.notes.label")}>
          <AnimatePresence initial={false}>
            {notes.map((note) => (
              <motion.li
                key={note.clientKey ?? note.id}
                initial={enter}
                animate={shown}
                exit={enter}
                transition={transition}
                className="overflow-hidden"
              >
                <div className="pt-2">
                  <NoteItem
                    note={note}
                    mine={isMine(note, user?.id)}
                    changeable={canChange(note, user?.id)}
                    failure={deleteFailure?.id === note.id ? deleteFailure.code : null}
                    onEdit={(body) => edit(note.id, body)}
                    onAskDelete={() => setConfirmId(note.id)}
                    onRetryDelete={() => void confirmDelete(note.id)}
                  />
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}

      <ConfirmDialog
        open={confirmId != null}
        onOpenChange={(open) => {
          if (!open) setConfirmId(null);
        }}
        title={t("admin:jobPage.notes.deleteTitle")}
        message={t("admin:jobPage.notes.deleteMessage")}
        confirmLabel={t("admin:jobPage.notes.deleteConfirm")}
        cancelLabel={t("admin:jobPage.notes.cancel")}
        variant="danger"
        onConfirm={() => {
          if (confirmId != null) void confirmDelete(confirmId);
        }}
      />
    </div>
  );
}
