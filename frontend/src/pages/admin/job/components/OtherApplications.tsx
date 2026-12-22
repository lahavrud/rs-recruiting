import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { statusLabelKey } from "@/components/admin/workspace/workspaceStages";
import { getApplications } from "@/services/adminApplications";
import type { ApplicationWithDetails } from "@/types/candidates";

/** "Other applications of this candidate": one cheap list call per opened candidate. */
export default function OtherApplications({
  candidateId,
  applicationId,
}: {
  candidateId: number;
  applicationId: number;
}) {
  const { t } = useTranslation("admin");
  const [others, setOthers] = useState<ApplicationWithDetails[]>([]);

  useEffect(() => {
    const ctrl = new AbortController();
    getApplications({ candidate_id: candidateId, limit: 20 }, ctrl.signal)
      .then((page) => setOthers(page.items.filter((a) => a.id !== applicationId)))
      .catch(() => setOthers([]));
    return () => ctrl.abort();
  }, [candidateId, applicationId]);

  return (
    <>
      {others.map((a) => (
        <span key={a.id} className="inline-flex flex-wrap items-baseline gap-x-2 text-[15px] text-admin-muted">
          {t("admin:jobPage.otherApplication")}
          <Link
            to={`/admin/jobs/${a.job_id}?candidate=${a.id}`}
            className="text-admin-text underline decoration-white/30 underline-offset-4"
          >
            {a.job.title}
          </Link>
          <span>{t(statusLabelKey(a.status))}</span>
        </span>
      ))}
    </>
  );
}
