import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useToast } from "@/hooks/useToast";
import JobFormDialog from "@/pages/admin/jobForm/JobFormDialog";
import type { JobAdminDetail, JobRead } from "@/types/jobs";

import ContactCompanyDialog from "./ContactCompanyDialog";

/** Edit the job (and delete it, behind the form's own confirmation), or email its company. Owns the dialogs' toasts. */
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

  return (
    <>
      <JobFormDialog
        mode="edit"
        open={editOpen}
        job={job}
        companyName={companyName}
        onClose={onEditClose}
        onSaved={(next) => {
          onSaved(next);
          onEditClose();
          toast.success(t("admin:jobPage.saved"));
        }}
        onDeleted={() => {
          toast.success(t("admin:jobPage.deleteDone"));
          navigate("/admin");
        }}
        onError={(what) =>
          toast.error(
            t(
              what === "delete"
                ? "admin:jobPage.deleteFailed"
                : "admin:jobPage.saveFailed",
            ),
          )
        }
      />
      <ContactCompanyDialog
        job={job}
        companyName={companyName}
        open={contactOpen}
        onClose={onContactClose}
      />
    </>
  );
}
