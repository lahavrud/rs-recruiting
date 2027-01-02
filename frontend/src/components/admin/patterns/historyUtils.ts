/** The audit action names a history can word; any other still reads ("unknown"). */
const ACTION_KEYS: Record<string, string> = {
  "candidate.consent": "consent",
  "candidate.terms_accept": "termsAccept",
  candidate_register_via_apply: "registerViaApply",
  "candidate.delete": "delete",
  "candidate.purge": "purge",
  "candidate.resume_replace": "resumeReplace",
  "candidate.resume_remove": "resumeRemove",
  "candidate.data_export_request": "dataExportRequest",
  "candidate.data_export_ready": "dataExportReady",
  "candidate.data_export_download": "dataExportDownload",
  "candidate.resume_view": "resumeView",
  "candidate.profile_update": "profileUpdate",
  "match.dismiss": "matchDismissed",
  account_deletion_requested: "deletionRequested",
  account_deleted: "accountDeleted",
  // The application's own history has no creation row for old applications: the API stands one in.
  "application.submitted": "applicationCreated",
  "application.pushed_by_admin": "applicationPushedByAdmin",
  "application.edit": "applicationEdited",
  "application.resume_replace": "applicationResumeReplaced",
  "application.delete": "applicationDeleted",
  "application.notes_update": "applicationNotesUpdated",
  "application.note_create": "noteAdded",
  "application.note_update": "noteEdited",
  "application.note_delete": "noteDeleted",
};

/** i18n key of a history event's sentence (a status change is drawn by `StatusChange` instead). */
export function historyLabelKey(event: {
  action: string;
  detail?: string | null;
}): string {
  const name =
    event.action === "application.create"
      ? event.detail?.includes("source=push_match")
        ? "applicationPushed"
        : "applicationCreated"
      : (ACTION_KEYS[event.action] ?? "unknown");
  return `admin:history.actions.${name}`;
}

export const STATUS_CHANGE = "application.status_change";

/**
 * An `application.status_change` row's `detail`: "FROM->TO", with " (no email)" when the move
 * sent the candidate nothing (an undo, a decline without the email). Rows written before every
 * writer used "FROM->TO" (job-close cascades, the stranded-application backfill) read e.g.
 * "JOB_CLOSED (cascade, job 7)": no previous status was recorded, so `from` is null.
 */
export function parseStatusChange(detail: string | null | undefined): {
  from: string | null;
  to: string;
  noEmail: boolean;
} {
  const text = detail ?? "";
  const [from, rest] = text.includes("->")
    ? (text.split("->") as [string, string])
    : [null, text];
  return {
    from: from?.trim() || null,
    to: rest.trim().split(" ")[0] ?? "",
    noEmail: rest.includes("(no email)"),
  };
}
