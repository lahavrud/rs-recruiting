import { useEffect, useRef, useState, type FormEvent } from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Field from "@/components/ui/Field";
import { useResetOnTrigger } from "@/hooks/useResetOnTrigger";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { InviteTokenCreate } from "@/types/invites";
import { validationErrorFields } from "@/utils/apiError";
import { focusFirstError } from "@/utils/focusFirstError";
import { EMAIL_RE } from "@/utils/validators";

const FORM_ID = "invite-form";
const EMAIL_ID = "invite-email";
// The backend's limit on the address (InviteTokenCreate.email).
const EMAIL_MAX = 255;
// The server's 409 code for an address that already has a live invite; `email_already_exists`,
// the other 409, is an address with an account.
const INVITE_PENDING = "invite_pending";

interface InviteFormProps {
  open: boolean;
  onClose: () => void;
  /** Sends the invite (the caller's hook adds it to the list); rejects with the server's refusal. */
  onSubmit: (body: InviteTokenCreate) => Promise<unknown>;
}

/**
 * An invite to register, sent to one address. An address that can't be right, or one the server
 * refuses (already registered, already invited), is said under the field, which takes focus; any
 * other failure is a line under the form that takes focus itself.
 */
export default function InviteFormDialog({ open, onClose, onSubmit }: InviteFormProps) {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [emailErrorKey, setEmailErrorKey] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const alertRef = useRef<HTMLParagraphElement>(null);

  useResetOnTrigger(open, () => {
    setEmail("");
    setEmailErrorKey(null);
    setErrorKey(null);
  });

  // The line takes focus once it is on the page (a submit clears it first, so a second failure
  // focuses it again).
  useEffect(() => {
    if (errorKey) alertRef.current?.focus();
  }, [errorKey]);

  function refuseEmail(key: string) {
    setEmailErrorKey(key);
    focusFirstError({ [EMAIL_ID]: key }, [EMAIL_ID]);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;
    setErrorKey(null);
    const value = email.trim();
    if (!value) return refuseEmail("common:validation.required");
    if (!EMAIL_RE.test(value)) return refuseEmail("admin:companies.validation.email");
    submittingRef.current = true;
    setEmailErrorKey(null);
    setIsSubmitting(true);
    try {
      await onSubmit({ email: value });
      toast.success(t("admin:companies.inviteForm.successMessage"));
      onClose();
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        const detail: unknown = err.response.data?.detail;
        refuseEmail(
          detail === INVITE_PENDING
            ? "admin:companies.inviteForm.errorPendingInvite"
            : "admin:companies.inviteForm.errorEmailExists",
        );
      } else if (validationErrorFields(err).includes("email")) {
        refuseEmail("admin:companies.validation.email");
      } else {
        setErrorKey("admin:companies.inviteForm.errorMessage");
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && !isSubmitting && onClose()}
      title={t("admin:companies.inviteForm.title")}
      description={t("admin:companies.inviteForm.description")}
      size="md"
      footer={
        <>
          <Button
            type="button"
            variant="quiet"
            size="control"
            onClick={onClose}
            disabled={isSubmitting}
          >
            {t("common:cancel")}
          </Button>
          <Button type="submit" form={FORM_ID} size="control" pending={isSubmitting}>
            {t("admin:companies.inviteForm.submitButton")}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={handleSubmit}>
        <Field
          id={EMAIL_ID}
          label={t("admin:companies.inviteForm.emailLabel")}
          error={emailErrorKey ? t(emailErrorKey) : undefined}
        >
          <input
            id={EMAIL_ID}
            type="email"
            dir="ltr"
            autoComplete="off"
            maxLength={EMAIL_MAX}
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setEmailErrorKey(null);
            }}
            placeholder={t("admin:companies.inviteForm.emailPlaceholder")}
            className={`text-end ${ADMIN_INPUT_CLS}`}
          />
        </Field>
        {errorKey && (
          <p
            ref={alertRef}
            role="alert"
            tabIndex={-1}
            className="mt-4 text-small text-destructive outline-none"
          >
            {t(errorKey)}
          </p>
        )}
      </form>
    </Dialog>
  );
}
