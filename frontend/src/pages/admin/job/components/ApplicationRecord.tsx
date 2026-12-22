import { useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import ApplicationActivityPanel from "@/pages/admin/components/ApplicationActivityPanel";
import type { ApplicationWithDetails } from "@/types/candidates";

/**
 * The application's record, below the answers and independent of them: today
 * the history of actions behind one toggle. Seam for PR 4: the notes composer
 * and list mount here, above the history.
 */
export default function ApplicationRecord({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
  const [history, setHistory] = useState(false);
  return (
    <section aria-label={t("admin:jobPage.record.label")} className="mt-1">
      <Button
        type="button"
        variant="admin-quiet"
        size="admin-sm"
        onClick={() => setHistory((s) => !s)}
        aria-expanded={history}
        className="-mx-3"
      >
        {history ? t("admin:jobPage.history.hide") : t("admin:jobPage.history.show")}
      </Button>
      {history && <ApplicationActivityPanel key={app.id} applicationId={app.id} />}
    </section>
  );
}
