import { useRef, useState, type ComponentProps, type Ref } from "react";

import { useTranslation } from "react-i18next";

import Icon from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";
import { formatDate } from "@/utils/formatDate";

import { emailName, noteWhen, type NoteView } from "../notesUtils";
import { Tip } from "./ContactIcons";
import NoteComposer from "./NoteComposer";
import NoteFailure from "./NoteFailure";

function IconAction({
  kind,
  label,
  onClick,
  ref,
  tipAlign,
}: {
  kind: "edit" | "delete";
  label: string;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
  tipAlign?: ComponentProps<typeof Tip>["align"];
}) {
  return (
    <button ref={ref} type="button" aria-label={label} onClick={onClick} className={`${buttonClass({ variant: "quiet", size: "icon" })} group relative`}>
      <Icon name={kind} className="size-[18px]" />
      <Tip label={label} align={tipAlign} />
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
  const card = useRef<HTMLElement>(null);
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
      ref={card}
      aria-busy={note.pending || undefined}
      className={`scroll-mb-6 rounded-container bg-surface-row px-4 max-wide:scroll-mb-28 pt-2 pb-3 transition-opacity duration-100 ${note.pending ? "opacity-60" : ""}`}
    >
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 text-small text-fg-muted">
        {author && (
          <span className="group relative font-medium text-fg">
            {author}
            {note.author_email && <Tip label={note.author_email} align="start" />}
          </span>
        )}
        <time dateTime={note.created_at} className="group relative">
          {noteWhen(note.created_at)}
          <Tip label={formatDate(note.created_at)} />
        </time>
        {note.edited_at && (
          <span className="group relative">
            {t("admin:jobPage.notes.edited")}
            <Tip label={formatDate(note.edited_at)} />
          </span>
        )}
        {note.is_legacy && <span>{t("admin:jobPage.notes.legacy")}</span>}
        {changeable && !editing && (
          <span className="-me-2 ms-auto flex">
            <IconAction ref={editButton} kind="edit" label={t("admin:jobPage.notes.edit")} onClick={() => setEditing(true)} />
            {/* At the card's end edge: its tip opens inward. */}
            <IconAction kind="delete" label={t("admin:jobPage.notes.delete")} onClick={onAskDelete} tipAlign="end" />
          </span>
        )}
      </div>
      {editing ? (
        <NoteComposer initial={note.body} requireChange onSave={onEdit} onDone={closeEdit} onCancel={closeEdit} />
      ) : (
        <p dir="auto" className="whitespace-pre-wrap break-words max-w-[62ch] text-body leading-relaxed text-fg">
          {note.body}
        </p>
      )}
      <NoteFailure code={failure} onRetry={onRetryDelete} scrollTarget={() => card.current} />
    </article>
  );
}
