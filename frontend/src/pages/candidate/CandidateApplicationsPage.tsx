import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { ApplicationStateBadge } from "@/components/shared/CandidateApplicationState";
import ErrorState from "@/components/ui/ErrorState";
import PageHeader from "@/components/ui/PageHeader";
import { useFetch } from "@/hooks/useFetch";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useResetOnTrigger } from "@/hooks/useResetOnTrigger";
import {
  listMyApplications,
  type CandidateApplicationListItem,
  type CandidateApplicationsPage as ApplicationsPageResult,
} from "@/services/candidate";
import { formatDaysAgo } from "@/utils/relativeTime";

const BANNER_DISMISS_MS = 4000;

export default function CandidateApplicationsPage() {
  const { t } = useTranslation("candidate");
  usePageTitle(t("candidate:applications.eyebrow"));
  const location = useLocation();
  const navigate = useNavigate();
  const [items, setItems] = useState<CandidateApplicationListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [isLoadMoreError, setIsLoadMoreError] = useState(false);
  const [withdrawnBanner, setWithdrawnBanner] = useState(
    () => !!(location.state as Record<string, unknown> | null)?.withdrawn,
  );
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (withdrawnBanner) {
      navigate(".", { replace: true, state: {} });
      bannerTimerRef.current = setTimeout(
        () => setWithdrawnBanner(false),
        BANNER_DISMISS_MS,
      );
    }
    return () => {
      if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const {
    data: firstPage,
    loading,
    error: fetchError,
    reload,
  } = useFetch<ApplicationsPageResult>(listMyApplications, []);
  useResetOnTrigger(firstPage, () => {
    setItems(firstPage!.items);
    setCursor(firstPage!.next_cursor);
  });

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    setIsLoadMoreError(false);
    try {
      const page = await listMyApplications(cursor);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.next_cursor);
    } catch {
      setIsLoadMoreError(true);
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <PageHeader
        isPageTitle
        eyebrow={t("candidate:applications.eyebrow")}
        subtitle={t("candidate:applications.subtitle")}
      />

      {withdrawnBanner && (
        <div className="mt-4 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
          {t("candidate:applications.withdraw.withdrawn")}
        </div>
      )}

      {loading && (
        <p className="mt-6 text-white/60">{t("candidate:applications.loading")}</p>
      )}

      {!!fetchError && !loading && (
        <ErrorState
          className="mt-6"
          message={t("candidate:applications.errors.listLoadFailed")}
          onRetry={reload}
        />
      )}

      {!loading && !fetchError && items.length === 0 && (
        <div className="mt-8 rounded-xl border border-white/8 bg-card p-8 text-center">
          <p className="text-white/70">{t("candidate:applications.empty")}</p>
          <Link
            to="/jobs"
            className="mt-4 inline-block rounded-sm bg-action px-4 py-2 text-sm font-medium text-on-action hover:bg-action-hover"
          >
            {t("candidate:applications.browseLink")}
          </Link>
        </div>
      )}

      {!loading && items.length > 0 && (
        <ul className="mt-8 space-y-3">
          {items.map((row) => (
            <li key={row.id}>
              <Link
                to={`/candidate/applications/${row.id}`}
                className="block rounded-xl border border-white/8 bg-card p-5 transition-colors hover:border-white/20 hover:bg-card-raised"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <span className="truncate font-medium text-copper">
                    {row.job.title}
                  </span>
                  <span className="shrink-0 text-xs text-white/50">
                    {formatDaysAgo(row.submitted_at, t)}
                  </span>
                </div>
                <div className="mt-3">
                  <ApplicationStateBadge state={row.state} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {isLoadMoreError && (
        <ErrorState
          className="mt-6"
          message={t("candidate:applications.errors.listLoadFailed")}
          onRetry={loadMore}
        />
      )}

      {!loading && cursor && !isLoadMoreError && (
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="rounded-sm border border-white/20 px-4 py-2 text-sm text-white/70 hover:border-white/40 hover:text-white/90 disabled:opacity-50"
          >
            {loadingMore
              ? t("candidate:applications.loading")
              : t("candidate:applications.loadMore")}
          </button>
        </div>
      )}
    </div>
  );
}
