import { useEffect, useRef, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import Dialog from "@/components/ui/Dialog";
import { useConfirmableClose } from "@/hooks/useConfirmableClose";
import { useResetOnTrigger } from "@/hooks/useResetOnTrigger";
import { useToast } from "@/hooks/useToast";
import type { CompanyProfileAdminCreate, CompanyProfileRead } from "@/types/auth";
import { focusFirstError } from "@/utils/focusFirstError";
import {
  COMPANY_PROFILE_FIELD_ORDER,
  validateCompanyProfile,
} from "@/utils/validators";

import CompanyProfileFields from "./CompanyProfileFields";
import { companyServerFieldErrors } from "./companyServerErrors";

const FORM_ID = "new-company-form";

interface CreateProps {
  open: boolean;
  onClose: () => void;
  /** Creates the company (the caller's hook); rejects with the server's refusal. */
  onSubmit: (body: CompanyProfileAdminCreate) => Promise<CompanyProfileRead>;
  onCreated: (profile: CompanyProfileRead) => void;
}

/**
 * A company added by the team (it has no account until it is invited). The form checks itself,
 * then asks once before creating; a refusal the server pins on a field (the contact email already
 * used, a 422) goes under that field, any other is a line under the form that takes focus.
 */
export default function CreateCompanyDialog({
  open,
  onClose,
  onSubmit,
  onCreated,
}: CreateProps) {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const [form, setForm] = useState<Partial<CompanyProfileAdminCreate>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isConfirmCreateOpen, setIsConfirmCreateOpen] = useState(false);
  const alertRef = useRef<HTMLParagraphElement>(null);

  const isDirty = !isSaving && Object.values(form).some((v) => v != null && v !== "");
  const { handleClose: requestClose, discardConfirm } = useConfirmableClose({
    isDirty,
    onClose,
  });

  // The line takes focus once it is on the page (a submit clears it first, so a second failure
  // focuses it again).
  useEffect(() => {
    if (failed) alertRef.current?.focus();
  }, [failed]);

  useResetOnTrigger(open, () => {
    setForm({});
    setErrors({});
    setFailed(false);
    setIsConfirmCreateOpen(false);
  });

  function set(key: keyof CompanyProfileAdminCreate, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  function requestSave(e: FormEvent) {
    e.preventDefault();
    if (isSaving) return;
    setFailed(false);
    const invalid = validateCompanyProfile(form, t);
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) {
      focusFirstError(invalid, COMPANY_PROFILE_FIELD_ORDER);
      return;
    }
    setIsConfirmCreateOpen(true);
  }

  async function executeSave() {
    setIsConfirmCreateOpen(false);
    setIsSaving(true);
    try {
      const created = await onSubmit({
        name: form.name!.trim(),
        company_id: form.company_id!.trim(),
        address: form.address!.trim(),
        contact_email: form.contact_email!.trim(),
        contact_first_name: form.contact_first_name!.trim(),
        contact_last_name: form.contact_last_name!.trim(),
        contact_mobile_phone: form.contact_mobile_phone!.trim(),
        contact_landline_phone: form.contact_landline_phone?.trim() || null,
      });
      toast.success(t("admin:companies.createdToast"));
      onCreated(created);
    } catch (err) {
      const fieldErrors = companyServerFieldErrors(t, err);
      if (Object.keys(fieldErrors).length > 0) {
        setErrors(fieldErrors);
        focusFirstError(fieldErrors, COMPANY_PROFILE_FIELD_ORDER);
      } else {
        setFailed(true);
      }
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!o && !isSaving) requestClose();
        }}
        title={t("admin:companies.newCompanyModalTitle")}
        description={t("admin:companies.newCompanyModalDescription")}
        size="lg"
        // The form is taller than a phone's screen: the actions stay in view while it scrolls.
        stickyFooter
        footer={
          <>
            <Button
              type="button"
              variant="quiet"
              size="control"
              onClick={requestClose}
              disabled={isSaving}
            >
              {t("common:cancel")}
            </Button>
            <Button type="submit" form={FORM_ID} size="control" pending={isSaving}>
              {t("admin:companies.createSubmit")}
            </Button>
          </>
        }
      >
        <form id={FORM_ID} noValidate onSubmit={requestSave}>
          <CompanyProfileFields form={form} setField={set} errors={errors} />
          {failed && (
            // Focused when it appears: the scroll margin stops it above the sticky footer, not behind it.
            <p
              ref={alertRef}
              role="alert"
              tabIndex={-1}
              className="mt-6 scroll-mb-24 text-small text-destructive outline-none"
            >
              {t("admin:companies.errors.createFailed")}
            </p>
          )}
        </form>
      </Dialog>
      <ConfirmDialog
        open={isConfirmCreateOpen}
        onOpenChange={(o) => !o && setIsConfirmCreateOpen(false)}
        title={t("admin:companies.createConfirmTitle")}
        message={t("admin:companies.createConfirmMessage", { name: form.name?.trim() })}
        confirmLabel={t("admin:companies.createSubmit")}
        onConfirm={executeSave}
      />
      {discardConfirm}
    </>
  );
}
