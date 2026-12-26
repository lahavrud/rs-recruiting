import { useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import Button from "@/components/ui/Button";
import { buttonClass } from "@/components/ui/interaction";
import ApplicationActivityPanel from "@/pages/admin/components/ApplicationActivityPanel";
import { OLD_RECORD_STATE } from "@/pages/admin/legacyRoutes";
import type { ApplicationWithDetails } from "@/types/candidates";

import ApplicationNotes from "./ApplicationNotes";

/**
 * The application's record, below the CV and independent of the answers: the
 * admin's notes (`ApplicationNotes`), then the history of actions behind one
 * toggle. The notes live here now; the quiet link to the old application
 * record stays only until that page is removed (PR 5b). It carries
 * `OLD_RECORD_STATE`: the bare address now leads back to this page.
 */
export default function ApplicationRecord({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
  const [history, setHistory] = useState(false);
  return (
    <section aria-label={t("admin:jobPage.record.label")} className="mt-6">
      <ApplicationNotes appId={app.id} />
      <div className="-mx-3 mt-4 flex flex-wrap items-center gap-x-1">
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
          state={OLD_RECORD_STATE}
          className={buttonClass({ variant: "quiet", size: "control-sm" })}
        >
          {t("admin:jobPage.record.legacy")}
        </Link>
      </div>
      {history && <ApplicationActivityPanel key={app.id} applicationId={app.id} />}
    </section>
  );
}
