import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import StatusChangeBadges from "@/pages/admin/components/StatusChangeBadges";
import { formatDate } from "@/utils/formatDate";

import { historyLabelKey } from "../personUtils";

import type { usePersonHistory } from "../usePersonPage";

/** The history: consent and terms, CV changes, each application's moves, newest first. */
export default function PersonHistory({ history }: { history: ReturnType<typeof usePersonHistory> }) {
  const { t } = useTranslation("admin");
  const { events, error, moreError, hasMore, isLoadingMore, loadMore } = history;
  let body;
  if (error) body = <p className="mt-2 text-small text-fg-muted">{t("admin:person.history.error")}</p>;
  else if (events == null) {
    body = (
      <div role="status" className="mt-3 space-y-3">
        <span className="sr-only">{t("admin:person.history.loading")}</span>
        <Skeleton className="h-5 w-72" />
        <Skeleton className="h-5 w-56" />
      </div>
    );
  } else if (events.length === 0) body = <p className="mt-2 text-small text-fg-muted">{t("admin:person.history.empty")}</p>;
  else {
    body = (
      <>
        <ol className="mt-3 space-y-4">
          {events.map((event) => (
            <li key={event.id} className="relative ps-5">
              <span aria-hidden="true" className="absolute start-0 top-2 size-1.5 rounded-full bg-fg-muted" />
              {event.job_title && <p className="text-small text-fg-muted">{event.job_title}</p>}
              {event.action === "application.status_change" ? (
                <div className="mt-1">
                  <StatusChangeBadges detail={event.detail} />
                </div>
              ) : (
                <p className="text-body text-fg">{t(historyLabelKey(event))}</p>
              )}
              <p className="mt-0.5 text-meta text-fg-muted">{formatDate(event.created_at)}</p>
            </li>
          ))}
        </ol>
        {hasMore && (
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button variant="quiet" size="control-sm" className="-mx-3" pending={isLoadingMore} onClick={() => void loadMore()}>
              {t("admin:person.history.more")}
            </Button>
            {moreError && (
              <p role="status" className="text-small text-fg">
                {t("admin:person.history.moreError")}
              </p>
            )}
          </div>
        )}
      </>
    );
  }
  return (
    <section aria-labelledby="person-history" className="border-t border-line py-8">
      <h2 id="person-history" className="text-body font-bold text-fg">
        {t("admin:person.history.title")}
      </h2>
      {body}
    </section>
  );
}
