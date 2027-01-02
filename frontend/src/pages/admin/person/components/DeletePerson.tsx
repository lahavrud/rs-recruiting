import { useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useToast } from "@/hooks/useToast";
import type { CandidateAdminRead } from "@/types/candidates";

import type { usePersonPage } from "../usePersonPage";

/**
 * The page's last section: the privacy delete. It scrubs the personal data, deletes the CV and
 * the account, keeps the applications (without who they were from) and sends no email; the
 * dialog says so and asks for the person's name typed out, as the search card's does.
 */
export default function DeletePerson({
  person,
  onDelete,
  onDeleted,
}: {
  person: CandidateAdminRead;
  onDelete: ReturnType<typeof usePersonPage>["erase"];
  onDeleted: () => void;
}) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [isOpen, setOpen] = useState(false);
  const [isPending, setPending] = useState(false);
  const name = person.full_name;

  async function confirm() {
    setPending(true);
    const result = await onDelete();
    setPending(false);
    if (result.ok) {
      toast.success(t("admin:search.person.deleted"));
      onDeleted();
      return;
    }
    toast.error(t(result.messageKey));
    // Gone already (another admin, the retention purge): nothing a retry could do.
    if (result.gone) {
      setOpen(false);
      onDeleted();
    }
  }

  return (
    <section aria-labelledby="person-delete" className="border-t border-line pt-8 pb-16">
      <h2 id="person-delete" className="text-body font-bold text-fg">
        {t("admin:person.delete.title")}
      </h2>
      <p className="mt-2 max-w-[62ch] text-small text-fg-muted">{t("admin:search.person.deleteNote")}</p>
      <Button variant="destructive" size="control-sm" className="mt-4" onClick={() => setOpen(true)}>
        {t("admin:search.person.delete")}
      </Button>
      <ConfirmDialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!isPending) setOpen(open);
        }}
        title={t("admin:search.person.deleteTitle", { name })}
        message={t("admin:search.person.deleteMessage")}
        confirmLabel={t("admin:search.person.deleteConfirm")}
        variant="destructive"
        isPending={isPending}
        confirmPhrase={{ value: name, label: t("admin:search.person.deletePhrase", { name }) }}
        onConfirm={confirm}
      />
    </section>
  );
}
