import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams } from "react-router-dom";

import AdminRouteFallback from "@/components/admin/AdminRouteFallback";
import ErrorState from "@/components/ui/ErrorState";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

import AdminNotFoundPage from "./AdminNotFoundPage";
import { isOldRecordState } from "./legacyRoutes";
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
  const target = useApplicationJobPath(id);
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
