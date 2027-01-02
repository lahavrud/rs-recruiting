import { useId, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import Dialog from "@/components/ui/Dialog";
import { useConfirmableClose } from "@/hooks/useConfirmableClose";
import type { JobRead } from "@/types/jobs";
import { focusFirstError } from "@/utils/focusFirstError";

import JobFormFields from "./components/JobFormFields";
import {
  createPayload,
  emptyJobForm,
  isJobFormDirty,
  JOB_FORM_FIELDS,
  jobFormOf,
  serverFieldErrors,
  updatePayload,
  validateJobForm,
  type JobFormErrors,
  type JobFormValues,
} from "./jobFormUtils";
import { useActiveCompanies, useJobWrites } from "./useJobForm";

export type JobFormFailure = "create" | "save" | "delete";

type Props = {
  open: boolean;
  onClose: () => void;
  /** A failure that belongs to no field (the network, a 500): the caller toasts it. */
  onError: (what: JobFormFailure) => void;
} & (
  | {
      mode: "create";
      job?: undefined;
      onCreated: (job: JobRead) => void;
      onSaved?: undefined;
      onDeleted?: undefined;
    }
  | {
      mode: "edit";
      job: JobRead | null;
      companyName?: string;
      onSaved: (job: JobRead) => void;
      /** The job is gone (after its own confirmation): the caller leaves its page. */
      onDeleted: () => void;
      onCreated?: undefined;
    }
);

/**
 * One form for a job, to create it (from the admin home) or edit it (from the job page), with
 * every field the admin endpoints take. Nothing is sent until the form's own checks pass; a
 * refused save says why under the field and focuses it. Editing sends only what changed.
 * Approving or rejecting a job waiting for approval isn't here: that is the job page's
 * `PendingApproval`, which also emails the company.
 */
export default function JobFormDialog(props: Props) {
  const { open, onClose, onError, mode } = props;
  const isCreate = mode === "create";
  const job = isCreate ? null : props.job;
  const { t } = useTranslation(["admin", "common"]);
  const formId = useId();
  const companies = useActiveCompanies(open && isCreate);
  const writes = useJobWrites();

  const [saved, setSaved] = useState<JobFormValues>(() =>
    job ? jobFormOf(job) : emptyJobForm(),
  );
  const [values, setValues] = useState<JobFormValues>(saved);
  const [errors, setErrors] = useState<JobFormErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Each opening starts from the job as saved (or an empty form): reset during render, so the
  // first frame of the dialog already shows it.
  const session = open ? (job ?? "new") : null;
  const [shownSession, setShownSession] = useState(session);
  if (session !== shownSession) {
    setShownSession(session);
    if (session) {
      const seed = job ? jobFormOf(job) : emptyJobForm();
      setSaved(seed);
      setValues(seed);
      setErrors({});
    }
  }

  // With one company to choose from, it is the choice.
  const list = companies.state.kind === "ready" ? companies.state.companies : [];
  const onlyCompany = list.length === 1 ? list[0].company_profile.id : null;
  const effective: JobFormValues = isCreate
    ? { ...values, company_id: values.company_id ?? onlyCompany }
    : values;

  const isDirty = isJobFormDirty(saved, values);
  const { handleClose, discardConfirm } = useConfirmableClose({ isDirty, onClose });

  function set<K extends keyof JobFormValues>(key: K, value: JobFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key])
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (isSaving || (!isCreate && !isDirty)) return;
    const invalid = validateJobForm(effective, t, { isCreate });
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) {
      focusFirstError(invalid, JOB_FORM_FIELDS);
      return;
    }
    setIsSaving(true);
    try {
      if (props.mode === "create") {
        props.onCreated(await writes.create(createPayload(effective)));
      } else if (job) {
        const update = updatePayload(saved, values);
        // Only whitespace changed: nothing to send, and the form is as saved.
        const next =
          Object.keys(update).length > 0 ? await writes.update(job.id, update) : job;
        props.onSaved(next);
      }
    } catch (err) {
      const fieldErrors = serverFieldErrors(err, t);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length > 0)
        focusFirstError(fieldErrors, JOB_FORM_FIELDS);
      else onError(isCreate ? "create" : "save");
    } finally {
      setIsSaving(false);
    }
  }

  async function confirmDelete() {
    if (!job || props.mode !== "edit") return;
    setIsDeleting(true);
    try {
      await writes.remove(job.id);
      setDeleteOpen(false);
      props.onDeleted();
    } catch {
      setDeleteOpen(false);
      onError("delete");
    } finally {
      setIsDeleting(false);
    }
  }

  const footer = (
    <div className="flex w-full flex-wrap items-center gap-2">
      {!isCreate && (
        <Button
          type="button"
          variant="destructive-quiet"
          size="control"
          className="-ms-3 me-auto"
          onClick={() => setDeleteOpen(true)}
        >
          {t("admin:jobs.form.delete")}
        </Button>
      )}
      <span className={isCreate ? "grow" : "hidden"} aria-hidden="true" />
      <Button
        type="button"
        variant="dismiss"
        size="control"
        onClick={handleClose}
        disabled={isSaving}
      >
        {t("common:cancel")}
      </Button>
      {/* Inactive, not disabled, while there is nothing to save: the focused button keeps focus. */}
      <Button
        type="submit"
        form={formId}
        size="control"
        pending={isSaving}
        inactive={!isCreate && !isDirty}
      >
        {isCreate ? t("admin:jobs.form.create") : t("common:save")}
      </Button>
    </div>
  );

  const companyName =
    props.mode === "edit" ? (props.companyName ?? job?.company_name) : undefined;

  return (
    <>
      <Dialog
        open={open && (isCreate || job != null)}
        onOpenChange={(o) => !o && handleClose()}
        title={
          isCreate ? t("admin:jobs.newJobModalTitle") : t("admin:jobs.editModalTitle")
        }
        size="lg"
        stickyFooter
        // A click outside would drop what was typed; Escape and the close button ask first.
        preventOutsideClose
        footer={footer}
      >
        <form id={formId} noValidate onSubmit={submit}>
          <JobFormFields
            values={effective}
            errors={errors}
            set={set}
            isCreate={isCreate}
            companies={companies.state}
            onRetryCompanies={companies.retry}
            savedStatus={job ? saved.status : null}
            companyName={companyName}
          />
        </form>
      </Dialog>

      {discardConfirm}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("admin:jobs.deleteConfirmTitle")}
        message={t("admin:jobs.deleteConfirmMessage")}
        confirmLabel={t("admin:jobs.deleteConfirmYes")}
        variant="destructive"
        isPending={isDeleting}
        onConfirm={confirmDelete}
      />
    </>
  );
}
