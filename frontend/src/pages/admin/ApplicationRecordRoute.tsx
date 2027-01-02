import { useEffect } from "react";

import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";

import AdminRouteFallback from "@/components/admin/AdminRouteFallback";
import LoadError from "@/components/admin/patterns/LoadError";
import PageTitle from "@/components/admin/patterns/PageTitle";
import { usePageTitle } from "@/hooks/usePageTitle";

import AdminNotFoundPage from "./AdminNotFoundPage";
import { isUnresolvedRecordState, UNRESOLVED_RECORD_STATE } from "./legacyRoutes";
import { useApplicationJobPath } from "./useApplicationJobPath";

/**
 * `/admin/applications/:id`, the old application record's address, which old
 * emails, bookmarks and history still reach. The record lives on its job's
 * page now, so the address leads there with the candidate open, replacing the
 * entry so Back does not bounce through it.
 */
export default function ApplicationRecordRoute() {
  const { id } = useParams();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const target = useApplicationJobPath(id);
  const leadsNowhere = target.kind === "notFound" || target.kind === "failed";
  // Same address, same element: only the state changes, so the sidebar opens its full nav.
  useEffect(() => {
    if (leadsNowhere && !isUnresolvedRecordState(state)) {
      navigate({ pathname, search }, { replace: true, state: UNRESOLVED_RECORD_STATE });
    }
  }, [leadsNowhere, state, pathname, search, navigate]);
  switch (target.kind) {
    case "found":
      return <Navigate to={target.to} replace />;
    case "notFound":
      return <AdminNotFoundPage />;
    case "failed":
      return <Failed retry={target.retry} />;
    default:
      // The job page's own skeleton (AdminRouteFallback reads this address as the job page's), so nothing jumps when it lands.
      return <AdminRouteFallback />;
  }
}

/** Titled like any admin page, so the failure has an h1 (focused on arrival) and a document title. */
function Failed({ retry }: { retry: () => void }) {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:oldRecord.title"));
  return (
    <div className="pt-2 sm:pt-6">
      <PageTitle title={t("admin:oldRecord.title")} />
      <LoadError message={t("admin:oldRecord.failed")} onRetry={retry} />
    </div>
  );
}
