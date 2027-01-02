import { useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Field from "@/components/ui/Field";
import { buttonClass } from "@/components/ui/interaction";
import { FADE, SETTLE } from "@/design/motion";
import { contactJob } from "@/services/adminJobs";
import { TEXTAREA_CLS } from "@/styles/forms";
import type { JobAdminDetail } from "@/types/jobs";

import { openingMessage, whatsappHref } from "../contactUtils";
import { approvalErrorKeyFor, isNoAccountError, telHref } from "../jobPageUtils";
import ActionButton from "./ActionButton";
import { ContactItem } from "./ContactIcons";

/** The backend's limit on the note (`JobContactEmailRequest.admin_note`). */
const NOTE_MAX = 2000;

/**
 * An email to the company about this job, with an optional note from the
 * admin. The send button confirms itself, then the dialog closes; a failure is
 * said under the note, which is kept, so nothing typed is lost.
 *
 * A company with no account has no inbox the system sends to, so nothing is
 * offered to send: the dialog says so and gives the contact person's details.
 * The same happens if the send is refused for that reason (409
 * `company_has_no_account`). It never says "sent" when nothing was.
 */
export default function ContactCompanyDialog({
  job,
  companyName,
  open,
  onClose,
}: {
  job: JobAdminDetail | null;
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
  // The send was refused: the company has no account after all.
  const [refused, setRefused] = useState(false);
  const noAccount = job?.company_has_account === false || refused;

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
      setRefused(false);
      setRound((n) => n + 1);
    }
  }

  if (noAccount && job) {
    return (
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={t("admin:jobPage.contactCompany.noAccount.title")}
        footer={
          <Button type="button" variant="quiet" size="control" onClick={close}>
            {t("common:close")}
          </Button>
        }
      >
        <NoAccountBody job={job} />
      </Dialog>
    );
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
                if (isNoAccountError(err)) {
                  setRefused(true);
                  return;
                }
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
            className="overflow-hidden pt-3 text-body text-fg"
          >
            {t(`admin:jobPage.contactCompany.errors.${failure}`)}
          </motion.p>
        )}
      </AnimatePresence>
    </Dialog>
  );
}

const LINK_CLS = `${buttonClass({ variant: "link", size: "control-sm" })} -mx-3`;

/** Why nothing can be sent, and who to reach instead. */
function NoAccountBody({ job }: { job: JobAdminDetail }) {
  const { t } = useTranslation("admin");
  const { name, phone, email } = job.company_contact;
  // The chat opens about this job, greeting the contact person by first name.
  const wa = whatsappHref(phone, openingMessage(t, { audience: "company", name, jobTitle: job.title }));
  const tel = telHref(phone);
  return (
    <div className="text-body text-fg">
      <p role="status">
        {t("admin:jobPage.contactCompany.noAccount.body")}
        {(phone || email) && <> {t("admin:jobPage.contactCompany.noAccount.reach")}</>}
      </p>
      <dl className="mt-4 grid grid-cols-[auto_1fr] items-center gap-x-6">
        {name && (
          <>
            <dt className="text-fg-muted">{t("admin:jobPage.contactCompany.noAccount.contact")}</dt>
            <dd className="flex h-10 items-center">{name}</dd>
          </>
        )}
        {phone && (
          <>
            <dt className="text-fg-muted">{t("admin:jobPage.contactCompany.noAccount.phone")}</dt>
            <dd className="flex items-center gap-1">
              {tel ? (
                <a href={tel} dir="ltr" className={LINK_CLS}>
                  {phone}
                </a>
              ) : (
                <span dir="ltr">{phone}</span>
              )}
              {wa && (
                <ContactItem
                  kind="whatsapp"
                  href={wa}
                  label={t("admin:jobPage.contact.whatsapp")}
                  name={name}
                />
              )}
            </dd>
          </>
        )}
        {email && (
          <>
            <dt className="text-fg-muted">{t("admin:jobPage.contactCompany.noAccount.email")}</dt>
            <dd>
              <a href={`mailto:${email}`} dir="ltr" className={LINK_CLS}>
                {email}
              </a>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
