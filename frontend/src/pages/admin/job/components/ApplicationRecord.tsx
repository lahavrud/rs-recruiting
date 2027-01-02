import { useId, useState } from "react";

import { useTranslation } from "react-i18next";

import HistoryList from "@/components/admin/patterns/HistoryList";
import Button from "@/components/ui/Button";
import type { ApplicationWithDetails } from "@/types/candidates";

import { useApplicationHistory } from "../useApplicationHistory";
import ApplicationNotes from "./ApplicationNotes";

/**
 * The application's record, below the CV and independent of the answers: the
 * admin's notes (`ApplicationNotes`), then the history of actions behind one
 * toggle, in the same rows as the person page's history.
 */
export default function ApplicationRecord({ app }: { app: ApplicationWithDetails }) {
  const { t } = useTranslation("admin");
  const [history, setHistory] = useState(false);
  const listId = useId();
  return (
    <section aria-label={t("admin:jobPage.record.label")} className="mt-6">
      <ApplicationNotes appId={app.id} />
      {/* The history reloads alone: after a retry, focus goes back to its toggle (`loadErrorFocus`). */}
      <div data-load-region>
        <div className="-mx-3 mt-4 flex flex-wrap items-center gap-x-1">
          <Button
            type="button"
            variant="quiet"
            size="control-sm"
            onClick={() => setHistory((s) => !s)}
            aria-expanded={history}
            aria-controls={history ? listId : undefined}
          >
            {history ? t("admin:jobPage.history.hide") : t("admin:jobPage.history.show")}
          </Button>
        </div>
        {history && <ApplicationHistory key={app.id} applicationId={app.id} listId={listId} />}
      </div>
    </section>
  );
}

function ApplicationHistory({ applicationId, listId }: { applicationId: number; listId: string }) {
  const history = useApplicationHistory(applicationId);
  return (
    <div id={listId} className="pb-2">
      <HistoryList history={history} />
    </div>
  );
}
