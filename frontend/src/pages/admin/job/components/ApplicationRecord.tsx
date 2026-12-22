import { useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import Button from "@/components/ui/Button";
import { buttonClass } from "@/components/ui/interaction";
import ApplicationActivityPanel from "@/pages/admin/components/ApplicationActivityPanel";
import type { ApplicationWithDetails } from "@/types/candidates";

/**
 * The application's record, below the answers and independent of them: today
 * the history of actions behind one toggle. Seam for a later PR: the notes
 * composer and list mount here, above the history. Until then the admin notes
 * live only on the old application record, so one quiet link leads there.
 */
export default function ApplicationRecord({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
  const [history, setHistory] = useState(false);
  return (
    <section aria-label={t("admin:jobPage.record.label")} className="mt-1">
      <div className="-mx-3 flex flex-wrap items-center gap-x-1">
        <Button
          type="button"
          variant="quiet"
          size="control-sm"
          onClick={() => setHistory((s) => !s)}
          aria-expanded={history}
        >
          {history ? t("admin:jobPage.history.hide") : t("admin:jobPage.history.show")}
        </Button>
        <Link
          to={`/admin/applications/${app.id}`}
          title={t("admin:jobPage.record.legacyHint")}
          className={buttonClass({ variant: "quiet", size: "control-sm" })}
        >
          {t("admin:jobPage.record.legacy")}
        </Link>
      </div>
      {history && <ApplicationActivityPanel key={app.id} applicationId={app.id} />}
    </section>
  );
}
