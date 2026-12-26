import { useTranslation } from "react-i18next";

import { statusBadgeCls, statusLabelKey } from "@/components/admin/workspace/workspaceStages";
import StatusBadge from "@/components/ui/StatusBadge";

interface Props {
  /** Audit row `detail` string in the `"FROM->TO"` shape written by `application.status_change`. */
  detail: string | null;
}

/**
 * Renders the "FROM ← TO" status badge pair for an `application.status_change` audit row.
 *
 * Rows written before every writer used "FROM->TO" (job-close cascades, the
 * stranded-application backfill) read e.g. "JOB_CLOSED (cascade, job 7)": no
 * previous status was recorded, so only the new one is shown. A move that
 * skipped the candidate's email (an undo) ends in " (no email)", said here.
 */
export default function StatusChangeBadges({ detail }: Props) {
  const { t } = useTranslation("admin");
  const text = detail ?? "";
  const [statusFrom, rest] = text.includes("->") ? text.split("->") : [null, text];
  const statusTo = rest.split(" ")[0];
  const noEmail = rest.includes("(no email)");

  const badge = (status: string) => (
    <StatusBadge
      label={t(statusLabelKey(status))}
      colorCls={statusBadgeCls(status)}
    />
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {statusFrom !== null && (
        <>
          {badge(statusFrom)}
          <span className="text-white/30" aria-hidden>
            ←
          </span>
        </>
      )}
      {badge(statusTo)}
      {noEmail && <span className="text-small text-fg-muted">{t("admin:applications.activity.noEmail")}</span>}
    </div>
  );
}
