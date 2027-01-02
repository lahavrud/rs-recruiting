import type { CandidateActivityEvent } from "@/types/audit";
import type { ApplicationWithDetails, CandidateAdminRead } from "@/types/candidates";

/** The audit action names the history can word; any other still reads ("unknown"). */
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
  "application.edit": "applicationEdited",
  "application.resume_replace": "applicationResumeReplaced",
  "application.delete": "applicationDeleted",
  "application.notes_update": "applicationNotesUpdated",
};

export function historyLabelKey(event: Pick<CandidateActivityEvent, "action" | "detail">): string {
  const name =
    event.action === "application.create"
      ? event.detail?.includes("source=push_match")
        ? "applicationPushed"
        : "applicationCreated"
      : (ACTION_KEYS[event.action] ?? "unknown");
  return `admin:person.history.actions.${name}`;
}

/** The CV an application was sent with; a legacy one has none of its own, so the profile's stands in. */
export function applicationCv(app: Pick<ApplicationWithDetails, "resume_path">, person: Pick<CandidateAdminRead, "resume_path">) {
  return app.resume_path ?? person.resume_path ?? null;
}

/**
 * Navigation state a link into a person page carries from the candidates list: the list's query
 * string (`?q=&sort=&...`), so the page's "חזרה למועמדים" returns to the same search and filters.
 */
export interface PersonEntryState {
  listSearch: string;
}

const LIST_PATH = "/admin/candidates";

/**
 * Whether this page was opened from the candidates list: only the list pushes `listSearch`, so the
 * history entry before this one is that list (a replace there, a filter, keeps it the list). Back
 * there, not a new visit, is what brings the list back where it was (#1344).
 */
export function openedFromList(state: unknown): boolean {
  return typeof (state as Partial<PersonEntryState> | null)?.listSearch === "string";
}

/** The list to go back to: the one the person was opened from, else the plain list. Only a query string is taken, never another path. */
export function candidatesListPath(state: unknown): string {
  const search = (state as Partial<PersonEntryState> | null)?.listSearch;
  return typeof search === "string" && search.startsWith("?") ? `${LIST_PATH}${search}` : LIST_PATH;
}
