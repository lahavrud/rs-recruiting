import { useEffect } from "react";

import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";

import AdminRouteFallback from "@/components/admin/AdminRouteFallback";
import ErrorState from "@/components/ui/ErrorState";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

import AdminNotFoundPage from "./AdminNotFoundPage";
import { isOldRecordState, isUnresolvedRecordState, UNRESOLVED_RECORD_STATE } from "./legacyRoutes";
import { useApplicationJobPath } from "./useApplicationJobPath";

const AdminApplicationsPage = lazyWithRetry(() => import("./AdminApplicationsPage"));

/**
 * `/admin/applications/:id`, the old application record's address, which old
 * emails, bookmarks and history still reach. The record lives on its job's
 * page now, so the address leads there with the candidate open, replacing the
 * entry so Back does not bounce through it. Links inside the old applications
 * pages carry `OLD_RECORD_STATE` and still open the old record (delete, the
 * legacy notes field) until those pages are removed (PR 5b).
 */
export default function ApplicationRecordRoute() {
  const { state } = useLocation();
  return isOldRecordState(state) ? <AdminApplicationsPage /> : <ApplicationRedirect />;
}

function ApplicationRedirect() {
  const { t } = useTranslation("admin");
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
      return <ErrorState variant="plain" message={t("admin:oldRecord.failed")} onRetry={target.retry} />;
    default:
      // The job page's own skeleton (AdminRouteFallback reads this address as the job page's), so nothing jumps when it lands.
      return <AdminRouteFallback />;
  }
}
