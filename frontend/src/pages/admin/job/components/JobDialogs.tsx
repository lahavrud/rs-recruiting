import { useState } from "react";

import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useToast } from "@/hooks/useToast";
import JobDialog from "@/pages/admin/components/JobDialog";
import { deleteJob } from "@/services/adminJobs";
import type { JobAdminDetail, JobRead } from "@/types/jobs";

import ContactCompanyDialog from "./ContactCompanyDialog";

/** Edit the job, delete it (behind a confirmation), or email its company. Owns the dialogs' state and their toasts. */
export default function JobDialogs({
  job,
  companyName,
  editOpen,
  onEditClose,
  contactOpen,
  onContactClose,
  onSaved,
}: {
  job: JobAdminDetail | null;
  companyName?: string;
  editOpen: boolean;
  onEditClose: () => void;
  contactOpen: boolean;
  onContactClose: () => void;
  onSaved: (job: JobRead) => void;
}) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);

  async function handleDelete() {
    if (!job) return;
    try {
      await deleteJob(job.id);
      toast.success(t("admin:jobPage.deleteDone"));
      navigate("/admin");
    } catch {
      toast.error(t("admin:jobPage.deleteFailed"));
    } finally {
      setDeleteOpen(false);
    }
  }

  return (
    <>
      <JobDialog
        job={editOpen ? job : null}
        companyName={companyName}
        onClose={onEditClose}
        onSaved={(next) => {
          onSaved(next);
          toast.success(t("admin:jobPage.saved"));
        }}
        onError={() => toast.error(t("admin:jobPage.saveFailed"))}
        onDelete={() => {
          onEditClose();
          setDeleteOpen(true);
        }}
      />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={t("admin:jobs.deleteConfirmTitle")}
        message={t("admin:jobs.deleteConfirmMessage")}
        confirmLabel={t("admin:jobs.deleteConfirmYes")}
        variant="destructive"
        onConfirm={handleDelete}
      />
      <ContactCompanyDialog job={job} companyName={companyName} open={contactOpen} onClose={onContactClose} />
    </>
  );
}
