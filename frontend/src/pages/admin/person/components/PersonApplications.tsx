import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { jobPath, statusHue, statusLabelKey } from "@/components/admin/workspace/workspaceStages";
import { buttonClass } from "@/components/ui/interaction";
import ResumeButton from "@/components/ui/ResumeViewer";
import Skeleton from "@/components/ui/Skeleton";
import { interactive } from "@/design/interactive";
import ReplaceResume from "@/pages/admin/job/components/ReplaceResume";
import { useApplicationNotes } from "@/pages/admin/job/useApplicationNotes";
import type { ApplicationWithDetails, CandidateAdminRead } from "@/types/candidates";
import { formatDate, formatDateLong } from "@/utils/formatDate";

import { applicationCv } from "../personUtils";

/**
 * Every application, newest first: the job (opens the job page on this person, in their stage),
 * its company, the stage in the stage's hue, when it was sent, the admin's notes (read here;
 * written on the job page) and the CV it was sent with, which can be replaced.
 */
export default function PersonApplications({
  person,
  applications,
  onReplaced,
}: {
  person: CandidateAdminRead;
  applications: ApplicationWithDetails[];
  onReplaced: (app: ApplicationWithDetails) => void;
}) {
  const { t } = useTranslation("admin");
  return (
    <section aria-labelledby="person-apps" className="border-t border-line py-8">
      <h2 id="person-apps" className="flex items-baseline gap-2.5 text-body font-bold text-fg">
        {t("admin:person.applications.title")}
        <span className="text-small font-normal text-fg-muted tabular-nums">{applications.length}</span>
      </h2>
      {applications.length === 0 ? (
        <p className="mt-2 text-small text-fg-muted">{t("admin:person.applications.none")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {applications.map((app) => (
            <ApplicationItem key={app.id} app={app} person={person} onReplaced={onReplaced} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ApplicationItem({
  app,
  person,
  onReplaced,
}: {
  app: ApplicationWithDetails;
  person: CandidateAdminRead;
  onReplaced: (app: ApplicationWithDetails) => void;
}) {
  const { t } = useTranslation("admin");
  const hue = statusHue(app.status);
  const cv = applicationCv(app, person);
  return (
    <li className="py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <Link
          to={jobPath(app.job_id, { status: app.status, applicationId: app.id })}
          className={`${interactive.link} inline-flex min-w-0 items-center gap-2 text-lead font-medium text-fg`}
        >
          <span aria-hidden="true" className={`h-4 w-0.5 shrink-0 rounded-full ${hue.bar}`} />
          <span className="truncate">{app.job.title}</span>
        </Link>
        <p className={`text-small font-medium ${hue.text}`}>{t(statusLabelKey(app.status))}</p>
      </div>
      <p className="mt-1 text-small text-fg-muted">
        {app.job.company_name}
        {app.job.company_name && (
          <span className="mx-1" aria-hidden="true">
            ·
          </span>
        )}
        {t("admin:person.applications.sent", { date: formatDateLong(app.created_at) })}
      </p>
      <Notes appId={app.id} />
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        {cv ? (
          <ResumeButton
            resumePath={cv}
            candidateName={person.full_name}
            label={t("admin:person.applications.cv")}
            className={buttonClass({ variant: "quiet", size: "control-sm" })}
          />
        ) : (
          <span className="text-small text-fg-muted">{t("admin:person.applications.noCv")}</span>
        )}
        {!person.is_deleted && (
          <div className="-mt-2">
            <ReplaceResume app={app} hasResume={cv != null} onReplaced={onReplaced} />
          </div>
        )}
      </div>
    </li>
  );
}

/** The application's notes, newest first, each with who wrote it and when. */
function Notes({ appId }: { appId: number }) {
  const { t } = useTranslation("admin");
  const { notes, loading, error } = useApplicationNotes(appId);
  if (loading) return <Skeleton className="mt-3 h-5 w-64" />;
  if (error) return <p className="mt-3 text-small text-fg-muted">{t("admin:person.applications.notesError")}</p>;
  if (!notes || notes.length === 0) return <p className="mt-3 text-small text-fg-muted">{t("admin:person.applications.noNotes")}</p>;
  return (
    <ul aria-label={t("admin:person.applications.notes")} className="mt-3 max-w-[62ch] space-y-3 border-s border-line ps-4">
      {notes.map((note) => (
        <li key={note.id}>
          <p className="whitespace-pre-wrap text-body text-fg">{note.body}</p>
          <p className="mt-0.5 text-meta text-fg-muted">
            {note.author_email ?? t("admin:person.applications.authorGone")}
            <span className="mx-1" aria-hidden="true">
              ·
            </span>
            {formatDate(note.created_at)}
          </p>
        </li>
      ))}
    </ul>
  );
}
