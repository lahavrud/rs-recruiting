import { useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { FADE, SETTLE } from "@/components/admin/workspace/adminMotion";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Field from "@/components/ui/Field";
import { contactJob } from "@/services/adminJobs";
import { TEXTAREA_CLS } from "@/styles/forms";
import type { JobRead } from "@/types/jobs";

import { approvalErrorKeyFor } from "../jobPageUtils";
import ActionButton from "./ActionButton";

/** The backend's limit on the note (`JobContactEmailRequest.admin_note`). */
const NOTE_MAX = 2000;

/**
 * An email to the company about this job, with an optional note from the
 * admin. The send button confirms itself, then the dialog closes; a failure is
 * said under the note, which is kept, so nothing typed is lost.
 */
export default function ContactCompanyDialog({
  job,
  companyName,
  open,
  onClose,
}: {
  job: JobRead | null;
  companyName?: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const reduced = useReducedMotion();
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  // Bumped on every open, so the send button starts fresh.
  const [round, setRound] = useState(0);

  function close() {
    setFailure(null);
    onClose();
  }

  function onOpenChange(next: boolean) {
    if (!next) close();
  }

  // Each opening starts clean: an earlier note was either sent or dropped on purpose.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setNote("");
      setRound((n) => n + 1);
    }
  }

  return (
    <Dialog
      open={open && job != null}
      onOpenChange={onOpenChange}
      title={t("admin:jobPage.contactCompany.title")}
      description={t("admin:jobPage.contactCompany.description", {
        company: companyName ?? job?.company_name ?? "",
        title: job?.title ?? "",
      })}
      footer={
        <>
          <Button type="button" variant="quiet" size="control" onClick={close}>
            {t("common:cancel")}
          </Button>
          {job && (
            <ActionButton
              key={round}
              label={t("admin:jobPage.contactCompany.send")}
              doneLabel={t("admin:jobPage.contactCompany.sent")}
              onPress={async () => {
                setFailure(null);
                await contactJob(job.id, note.trim());
              }}
              onSettled={close}
              onFailed={(err) => {
                // The send button stays, so pressing it again is the retry.
                const key = approvalErrorKeyFor(err);
                setFailure(key === "notFound" || key === "tooMany" ? key : "generic");
              }}
            />
          )}
        </>
      }
    >
      <Field label={t("admin:jobPage.contactCompany.noteLabel")} optional>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={5}
          maxLength={NOTE_MAX}
          placeholder={t("admin:jobPage.contactCompany.notePlaceholder")}
          className={TEXTAREA_CLS}
        />
      </Field>
      <AnimatePresence initial={false}>
        {failure && (
          <motion.p
            key="error"
            role="alert"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={reduced ? FADE : SETTLE}
            className="overflow-hidden pt-3 text-[15px] text-fg"
          >
            {t(`admin:jobPage.contactCompany.errors.${failure}`)}
          </motion.p>
        )}
      </AnimatePresence>
    </Dialog>
  );
}
