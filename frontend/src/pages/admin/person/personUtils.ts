import type { ApplicationWithDetails, CandidateAdminRead } from "@/types/candidates";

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

/** The list to go back to: the one the person was opened from, else the plain list. Only a query string is taken, never another path. */
export function candidatesListPath(state: unknown): string {
  const search = (state as Partial<PersonEntryState> | null)?.listSearch;
  return typeof search === "string" && search.startsWith("?") ? `${LIST_PATH}${search}` : LIST_PATH;
}
