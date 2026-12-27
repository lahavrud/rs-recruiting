import { useId, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import Field from "@/components/ui/Field";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { AdminCompanyPage } from "@/types/companies";

import { nameMatches } from "../companyPageUtils";

/**
 * The page's last section: deleting the company. The dialog says what goes with it, counted
 * (the DB cascades: its jobs, every application on them with their notes, its sign-in account
 * and, with an account, its logo, signature and contract), and what stays (the candidates, and
 * the audit rows of each deleted application). It asks for the company's name typed out.
 */
export default function DeleteCompany({
  page,
  onDelete,
  onDeleted,
}: {
  page: AdminCompanyPage;
  onDelete: () => Promise<void>;
  onDeleted: () => void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const [open, setOpen] = useState(false);
  return (
    <section
      aria-labelledby="company-delete"
      className="border-t border-line pt-8 pb-16"
    >
      <h2 id="company-delete" className="text-body font-bold text-fg">
        {t("admin:companyPage.delete.title")}
      </h2>
      <p className="mt-2 max-w-[62ch] text-small text-fg-muted">
        {t("admin:companyPage.delete.body")}
      </p>
      <Button
        variant="destructive"
        size="control-sm"
        className="mt-4"
        onClick={() => setOpen(true)}
      >
        {t("admin:companyPage.delete.action")}
      </Button>
      {open && (
        <DeleteDialog
          page={page}
          onClose={() => setOpen(false)}
          onDelete={onDelete}
          onDeleted={onDeleted}
        />
      )}
    </section>
  );
}

function DeleteDialog({
  page,
  onClose,
  onDelete,
  onDeleted,
}: {
  page: AdminCompanyPage;
  onClose: () => void;
  onDelete: () => Promise<void>;
  onDeleted: () => void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const inputId = useId();
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const { name } = page.profile;
  const { jobs, applications, users } = page.delete_impact;
  const matches = nameMatches(typed, name);

  const lines = [
    jobs > 0 && t("admin:companyPage.delete.jobs", { count: jobs }),
    applications > 0 &&
      t("admin:companyPage.delete.applications", { count: applications }),
    users > 0 && t("admin:companyPage.delete.account"),
    users > 0 && t("admin:companyPage.delete.files"),
  ].filter((line): line is string => Boolean(line));

  async function confirm(e?: FormEvent) {
    e?.preventDefault();
    if (!matches || pending) return;
    setPending(true);
    try {
      await onDelete();
      toast.success(t("admin:companyPage.delete.deleted", { name }));
      onDeleted();
    } catch {
      toast.error(t("admin:companyPage.delete.error"));
      setPending(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && !pending && onClose()}
      title={t("admin:companyPage.delete.dialogTitle", { name })}
      size="md"
      footer={
        <>
          <Button variant="quiet" onClick={onClose} disabled={pending}>
            {t("common:cancel")}
          </Button>
          <Button
            variant="destructive"
            pending={pending}
            disabled={!matches}
            onClick={() => confirm()}
          >
            {t("admin:companyPage.delete.confirm")}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-small text-fg">
        {lines.length > 0 && (
          <div>
            <p>{t("admin:companyPage.delete.willDelete")}</p>
            <ul className="mt-2 list-disc space-y-1 ps-5">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-fg-muted">{t("admin:companyPage.delete.kept")}</p>
        <p className="font-medium">{t("admin:companyPage.delete.final")}</p>
        <form noValidate onSubmit={confirm}>
          <Field id={inputId} label={t("admin:companyPage.delete.typeName", { name })}>
            <input
              id={inputId}
              value={typed}
              autoComplete="off"
              // The dialog opens to type the name (the Dialog itself leaves focus where it was).
              autoFocus
              spellCheck={false}
              onChange={(e) => setTyped(e.target.value)}
              className={ADMIN_INPUT_CLS}
            />
          </Field>
        </form>
      </div>
    </Dialog>
  );
}
