import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import DeskSkeleton from "@/components/admin/workspace/DeskSkeleton";
import { JOB_ASIDE_SURFACE_CLS, JOB_DESK_CLS, JOB_DESK_INNER_CLS, JOB_GRID_CLS } from "@/components/admin/workspace/jobLayout";

const JOB_PATH = /^\/admin\/jobs\/\d+$/;

/**
 * What an admin route shows while its chunk loads: the page's own skeleton
 * inside the admin shell, never a spinner. The job page gets its two columns,
 * every other page a quiet heading and a few rows.
 */
export default function AdminRouteFallback() {
  const { t } = useTranslation("common");
  const { pathname } = useLocation();
  if (JOB_PATH.test(pathname)) {
    return (
      <div className={JOB_GRID_CLS}>
        <div aria-hidden="true" className={`hidden animate-pulse space-y-2 wide:block ${JOB_ASIDE_SURFACE_CLS}`}>
          <div className="h-6 w-40 rounded-sm bg-white/8" />
          <div className="h-5 w-28 rounded-sm bg-white/6" />
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-12 rounded-sm bg-white/6" />
          ))}
        </div>
        <div className={JOB_DESK_CLS}>
          <div className={JOB_DESK_INNER_CLS}>
            <DeskSkeleton />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div role="status" aria-label={t("common:loading")} className="animate-pulse space-y-3 pt-3">
      <div className="h-10 w-72 max-w-full rounded-sm bg-white/8" />
      <div className="h-5 w-full max-w-lg rounded-sm bg-white/6" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="h-14 rounded-sm bg-white/6" />
      ))}
    </div>
  );
}
