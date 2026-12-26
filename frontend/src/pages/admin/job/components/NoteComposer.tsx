import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import { ADMIN_TEXTAREA_CLS } from "@/styles/forms";

import { NOTE_COUNT_FROM, NOTE_MAX_LENGTH, noteErrorKeyFor, noteLength } from "../notesUtils";
import ActionButton, { type ActionButtonHandle } from "./ActionButton";
import NoteFailure from "./NoteFailure";

const ROWS = 4;

interface Props {
  id?: string;
  initial?: string;
  /** An edit: saving the text as it was is not offered. */
  requireChange?: boolean;
  /** Resolves when the server kept the note; rejects otherwise (the text stays). */
  onSave: (body: string) => Promise<void>;
  /** After the confirmation has been shown. */
  onDone: () => void;
  onCancel: () => void;
  /** Each keystroke, for a draft that outlives the composer. */
  onChange?: (text: string) => void;
}

/**
 * Writing a note: a new one, or an edit in place. The save confirms on the
 * button ("נשמרה" with a check) and then the composer closes. A failed save
 * keeps the text, says so right under it and offers to try again. The count
 * appears only near the backend's limit, counted as the backend counts.
 */
export default function NoteComposer({ id, initial = "", requireChange = false, onSave, onDone, onCancel, onChange }: Props) {
  const { t } = useTranslation("admin");
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  // Saved and showing "נשמרה": the text is what was sent, so it cannot change before the composer closes.
  const [kept, setKept] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const save = useRef<ActionButtonHandle>(null);

  // Open with the caret after the text, ready to type. (Scrolling is the opener's: a new note's composer is still opening.)
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  const used = noteLength(text);
  const tooLong = used > NOTE_MAX_LENGTH;
  const unchanged = requireChange && text.trim() === initial.trim();
  const showCount = used >= NOTE_COUNT_FROM;

  async function press() {
    setSaving(true);
    setFailure(null);
    try {
      await onSave(text);
      setKept(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={root} id={id} className="max-w-[62ch] scroll-mb-6 pt-2 max-wide:scroll-mb-28">
      <textarea
        ref={field}
        dir="auto"
        rows={ROWS}
        value={text}
        readOnly={saving || kept}
        aria-label={t("admin:jobPage.notes.field")}
        aria-invalid={tooLong || undefined}
        placeholder={t("admin:jobPage.notes.placeholder")}
        onChange={(e) => {
          setText(e.target.value);
          onChange?.(e.target.value);
        }}
        className={ADMIN_TEXTAREA_CLS}
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ActionButton
          ref={save}
          variant="outline"
          label={t("admin:jobPage.notes.save")}
          doneLabel={t("admin:jobPage.notes.saved")}
          disabled={!text.trim() || tooLong || unchanged}
          onPress={press}
          onSettled={onDone}
          onFailed={(err) => setFailure(noteErrorKeyFor(err, "save"))}
        />
        {/* While the save is in flight, closing would hide a failure that brings the text back. */}
        <Button type="button" variant="quiet" size="control" pending={saving} onClick={onCancel}>
          {t("admin:jobPage.notes.cancel")}
        </Button>
        {showCount && (
          <span aria-live="polite" className={`ms-auto text-small ${tooLong ? "text-destructive" : "text-fg-muted"}`}>
            {t(tooLong ? "admin:jobPage.notes.tooLong" : "admin:jobPage.notes.count", {
              used: used.toLocaleString("he-IL"),
              max: NOTE_MAX_LENGTH.toLocaleString("he-IL"),
            })}
          </span>
        )}
      </div>
      <NoteFailure code={failure} onRetry={() => save.current?.press()} scrollTarget={() => root.current} />
    </div>
  );
}
