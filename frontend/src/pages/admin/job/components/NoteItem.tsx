import { useRef, useState, type ReactNode, type Ref } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import { buttonClass } from "@/components/ui/interaction";
import { formatDate } from "@/utils/formatDate";

import { emailName, isNoteRetryable, noteWhen, type NoteView } from "../notesUtils";
import { Tip } from "./ContactIcons";
import NoteComposer from "./NoteComposer";

const ICONS = {
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16v4Z" />
      <path d="m13 7 4 4" />
    </>
  ),
  delete: <path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" />,
} satisfies Record<string, ReactNode>;

function IconAction({ kind, label, onClick, ref }: { kind: keyof typeof ICONS; label: string; onClick: () => void; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button ref={ref} type="button" aria-label={label} onClick={onClick} className={`${buttonClass({ variant: "quiet", size: "icon" })} group relative`}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] fill-none stroke-current stroke-[1.6]" strokeLinecap="round" strokeLinejoin="round">
        {ICONS[kind]}
      </svg>
      <Tip label={label} />
    </button>
  );
}

interface Props {
  note: NoteView;
  mine: boolean;
  /** The admin's own note, not the legacy one: edit and delete are offered. */
  changeable: boolean;
  /** A delete of this note failed (it is back in the list): the i18n key under `jobPage.notes.errors`. */
  failure: string | null;
  onEdit: (body: string) => Promise<void>;
  onAskDelete: () => void;
  onRetryDelete: () => void;
}

/**
 * One note: who wrote it and when, then the text as written (line breaks kept,
 * nothing turned into a link). The admin's own notes can be edited in place
 * and deleted; a note carried over from the old single notes field says so.
 */
export default function NoteItem({ note, mine, changeable, failure, onEdit, onAskDelete, onRetryDelete }: Props) {
  const { t } = useTranslation("admin");
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  // Back to the edit button, so the keyboard is where the admin left it.
  function closeEdit() {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus({ preventScroll: true }));
  }
  const author = mine
    ? t("admin:jobPage.notes.me")
    : note.author_email
      ? emailName(note.author_email)
      : note.is_legacy
        ? null
        : t("admin:jobPage.notes.formerAdmin");

  return (
    <article
      aria-busy={note.pending || undefined}
      className={`rounded-container bg-admin-row px-4 pt-2 pb-3 transition-opacity duration-100 ${note.pending ? "opacity-60" : ""}`}
    >
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 text-[14px] text-admin-muted">
        {author && (
          <span className="font-medium text-admin-text" title={note.author_email ?? undefined}>
            {author}
          </span>
        )}
        <time dateTime={note.created_at} title={formatDate(note.created_at)}>
          {noteWhen(note.created_at)}
        </time>
        {note.edited_at && (
          <span title={formatDate(note.edited_at)}>{t("admin:jobPage.notes.edited")}</span>
        )}
        {note.is_legacy && <span>{t("admin:jobPage.notes.legacy")}</span>}
        {changeable && !editing && (
          <span className="-me-2 ms-auto flex">
            <IconAction ref={editButton} kind="edit" label={t("admin:jobPage.notes.edit")} onClick={() => setEditing(true)} />
            <IconAction kind="delete" label={t("admin:jobPage.notes.delete")} onClick={onAskDelete} />
          </span>
        )}
      </div>
      {editing ? (
        <NoteComposer initial={note.body} requireChange onSave={onEdit} onDone={closeEdit} onCancel={closeEdit} />
      ) : (
        <p dir="auto" className="whitespace-pre-wrap break-words text-[15.5px] leading-relaxed text-admin-text">
          {note.body}
        </p>
      )}
      {failure && (
        <p role="alert" className="flex flex-wrap items-center gap-x-3 pt-2 text-[15px] text-admin-text">
          <span>{t(`admin:jobPage.notes.errors.${failure}`)}</span>
          {isNoteRetryable(failure) && (
            <Button type="button" variant="link" size="control-sm" onClick={onRetryDelete}>
              {t("admin:jobPage.notes.errors.retry")}
            </Button>
          )}
        </p>
      )}
    </article>
  );
}
