import { useTranslation } from "react-i18next";

import {
  statusHue,
  statusLabelKey,
} from "@/components/admin/workspace/workspaceStages";
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import type { HistoryState } from "@/hooks/useCursorHistory";
import { formatDate } from "@/utils/formatDate";

import { historyLabelKey, parseStatusChange, STATUS_CHANGE } from "./historyUtils";
import LoadError from "./LoadError";

/** What a history row needs of an audit event (a person's events also name their job). */
export interface HistoryEvent {
  id: number;
  action: string;
  detail?: string | null;
  created_at: string;
  job_title?: string | null;
}

/**
 * A status move as words in their stage's hue, "from ← to", with no badge around them. A screen
 * reader hears one sentence instead of two labels and an arrow.
 */
export function StatusChange({ detail }: { detail: string | null | undefined }) {
  const { t } = useTranslation("admin");
  const { from, to, noEmail } = parseStatusChange(detail);
  const word = (status: string) => (
    <span className={`font-medium ${statusHue(status).text}`}>
      {t(statusLabelKey(status))}
    </span>
  );
  return (
    <p className="flex flex-wrap items-baseline gap-x-2 text-body">
      <span className="sr-only">
        {from
          ? t("admin:history.move", {
              from: t(statusLabelKey(from)),
              to: t(statusLabelKey(to)),
            })
          : t("admin:history.moveTo", { to: t(statusLabelKey(to)) })}
      </span>
      <span aria-hidden="true" className="contents">
        {from && (
          <>
            {word(from)}
            <span className="text-fg-muted">←</span>
          </>
        )}
        {word(to)}
      </span>
      {noEmail && (
        <span className="text-small text-fg-muted">{t("admin:history.noEmail")}</span>
      )}
    </p>
  );
}

/**
 * A record's history (a person's, an application's), newest first: one row per event, a quiet dot,
 * the job it belongs to when the record spans several, what happened (a status move in its stage's
 * words, anything else as a sentence), and the date. Loading, failure, nothing yet and "more" are
 * said in the same place the rows go.
 */
export default function HistoryList<T extends HistoryEvent>({
  history,
  id,
}: {
  history: HistoryState<T>;
  id?: string;
}) {
  const { t } = useTranslation("admin");
  const { events, error, moreError, hasMore, isLoadingMore, loadMore, reload } = history;
  if (error) return <LoadError variant="inline" className="mt-2" message={t("admin:history.error")} onRetry={reload} />;
  if (events == null) {
    return (
      <div role="status" className="mt-3 space-y-3">
        <span className="sr-only">{t("admin:history.loading")}</span>
        <Skeleton className="h-5 w-72 max-w-full" />
        <Skeleton className="h-5 w-56 max-w-full" />
      </div>
    );
  }
  if (events.length === 0)
    return <p className="mt-2 text-small text-fg-muted">{t("admin:history.empty")}</p>;
  return (
    <>
      <ol id={id} className="mt-3 space-y-4">
        {events.map((event) => (
          <li key={event.id} className="relative ps-5">
            <span
              aria-hidden="true"
              className="absolute start-0 top-2 size-1.5 rounded-full bg-fg-muted"
            />
            {event.job_title && (
              // The title is its own direction on an inline span, not the row: a Latin title keeps its
              // period at its end and stays beside its dot.
              <p className="text-small text-fg-muted wrap-anywhere">
                <span dir="auto">{event.job_title}</span>
              </p>
            )}
            {event.action === STATUS_CHANGE ? (
              <StatusChange detail={event.detail} />
            ) : (
              <p className="text-body text-fg">{t(historyLabelKey(event))}</p>
            )}
            <p className="mt-0.5 text-meta text-fg-muted">
              {formatDate(event.created_at)}
            </p>
          </li>
        ))}
      </ol>
      {hasMore && (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
          <Button
            variant="quiet"
            size="control-sm"
            className="-ms-3"
            pending={isLoadingMore}
            onClick={() => void loadMore()}
          >
            {t("admin:history.more")}
          </Button>
          {moreError && (
            <p role="status" className="text-small text-fg">
              {t("admin:history.moreError")}
            </p>
          )}
        </div>
      )}
    </>
  );
}
