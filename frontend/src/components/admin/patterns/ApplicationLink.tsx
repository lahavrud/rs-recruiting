import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { jobPath, statusHue, statusLabelKey } from "@/components/admin/workspace/workspaceStages";
import { interactive } from "@/design/interactive";
import type { CandidateSearchApplication } from "@/types/candidates";

/**
 * One application as a link to its job page, opened on that candidate in their stage:
 * the stage's bar, the job, and the status in the stage's hue.
 */
export default function ApplicationLink({
  app,
  onNavigate,
  className = "",
}: {
  app: CandidateSearchApplication;
  /** Called when the link is followed (a dialog around it closes). */
  onNavigate?: () => void;
  /** Extra classes (a row that lets clicks through around the link adds `pointer-events-auto`). */
  className?: string;
}) {
  const { t } = useTranslation("admin");
  const hue = statusHue(app.status);
  return (
    <Link
      to={jobPath(app.job_id, { status: app.status, applicationId: app.id })}
      onClick={onNavigate}
      className={`${interactive.link} inline-flex min-w-0 max-w-full items-center gap-2 text-small text-fg ${className}`}
    >
      <span aria-hidden="true" className={`h-3.5 w-0.5 shrink-0 rounded-full ${hue.bar}`} />
      {/* Its own direction on the truncating span itself, so a long Latin title is cut at its end. */}
      <span dir="auto" className="truncate">
        {app.job_title}
      </span>
      <span className="sr-only">, </span>
      <span className={`shrink-0 ${hue.text}`}>{t(statusLabelKey(app.status))}</span>
    </Link>
  );
}
