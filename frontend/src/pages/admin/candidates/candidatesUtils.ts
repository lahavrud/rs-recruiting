import { ApplicationStatus } from "@/types/enums";
import { normalizeQuery } from "@/utils/phoneSearch";

/** The list's order: the latest activity first (default), the newest sign-up, or names A to Z. */
export type CandidateSort = "activity" | "created" | "name";

export const DEFAULT_CANDIDATE_SORT: CandidateSort = "activity";

/** `?sort=` values, in the menu's order. */
export const CANDIDATE_SORTS: readonly CandidateSort[] = ["activity", "created", "name"];

/** The page's whole state. It lives in the URL (`?q=&stage=&job=&cv=1&noapp=1&sort=&deleted=1`), so Back restores it. */
export interface CandidatesQuery {
  q: string;
  stage: ApplicationStatus | null;
  job: number | null;
  hasCv: boolean;
  noApplications: boolean;
  deleted: boolean;
  sort: CandidateSort;
}

const STATUSES = new Set<string>(Object.values(ApplicationStatus));

/**
 * The longest search, in characters: the API's `max_length` on `GET /api/admin/candidates/list`
 * `?q=`. The field stops there, and a longer `?q=` from a link is cut to it, so the page never
 * sends a search the API refuses.
 */
export const CANDIDATE_QUERY_MAX = 100;

/** The name the server gives an erased person (`scrub_candidate_pii`). */
export const ERASED_NAME = "[מחוק]";

/**
 * The first `CANDIDATE_QUERY_MAX` characters, counted in code points as the API's `max_length`
 * counts them. A UTF-16 `slice` can split an emoji, and the lone half makes `encodeURIComponent`
 * throw, so the list would fail to load for good.
 */
function capQuery(q: string): string {
  return Array.from(q).slice(0, CANDIDATE_QUERY_MAX).join("");
}

/** Reads the state from the URL; anything not recognised is the default. */
export function readCandidatesQuery(params: URLSearchParams): CandidatesQuery {
  const stage = params.get("stage");
  const job = Number(params.get("job"));
  const sort = params.get("sort");
  return {
    q: capQuery(params.get("q") ?? ""),
    stage: stage != null && STATUSES.has(stage) ? (stage as ApplicationStatus) : null,
    job: Number.isInteger(job) && job > 0 ? job : null,
    hasCv: params.get("cv") === "1",
    noApplications: params.get("noapp") === "1",
    deleted: params.get("deleted") === "1",
    sort: sort === "created" || sort === "name" ? sort : DEFAULT_CANDIDATE_SORT,
  };
}

/**
 * The URL with `patch` applied, leaving out what is the default. Other params stay. "No
 * applications" excludes a stage or a job (no one has both), so choosing one drops the other.
 */
export function withCandidatesQuery(params: URLSearchParams, patch: Partial<CandidatesQuery>): URLSearchParams {
  const next = { ...readCandidatesQuery(params), ...patch };
  if (patch.noApplications) {
    next.stage = null;
    next.job = null;
  } else if (patch.stage != null || patch.job != null) {
    next.noApplications = false;
  }
  const out = new URLSearchParams(params);
  for (const key of ["q", "stage", "job", "cv", "noapp", "deleted", "sort"]) out.delete(key);
  const q = capQuery(next.q).trim();
  if (q) out.set("q", q);
  if (next.stage) out.set("stage", next.stage);
  if (next.job != null) out.set("job", String(next.job));
  if (next.hasCv) out.set("cv", "1");
  if (next.noApplications) out.set("noapp", "1");
  if (next.deleted) out.set("deleted", "1");
  if (next.sort !== DEFAULT_CANDIDATE_SORT) out.set("sort", next.sort);
  return out;
}

/** True when something narrows the list (the sort doesn't). */
export function isNarrowed(query: CandidatesQuery): boolean {
  return (
    query.q.trim() !== "" ||
    query.stage != null ||
    query.job != null ||
    query.hasCv ||
    query.noApplications ||
    query.deleted
  );
}

/** What the page sends for `sort` (the backend names the newest sign-up `created_at`). */
export const API_SORT = { activity: "activity", created: "created_at", name: "name" } as const;

/**
 * A match snippet cut into text before, the hit, and text after (case-insensitive); no hit: all
 * before. The needle is what the API searched (`normalizeQuery`: no direction marks, trimmed),
 * with whitespace collapsed as the snippet's is. Lower-casing can change a string's length ("İ"
 * becomes two code units), so the hit is mapped back to the snippet character by character.
 */
export function splitAtHit(snippet: string, query: string): [string, string, string] {
  const needle = normalizeQuery(query).replace(/\s+/g, " ").toLocaleLowerCase();
  if (!needle) return [snippet, "", ""];
  let lowered = "";
  // For each code unit of `lowered`: where its character starts and ends in `snippet`.
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < snippet.length; ) {
    const char = String.fromCodePoint(snippet.codePointAt(i) ?? 0);
    const low = char.toLocaleLowerCase();
    for (let k = 0; k < low.length; k++) {
      starts.push(i);
      ends.push(i + char.length);
    }
    lowered += low;
    i += char.length;
  }
  const at = lowered.indexOf(needle);
  if (at < 0) return [snippet, "", ""];
  const from = starts[at];
  const to = ends[at + needle.length - 1];
  return [snippet.slice(0, from), snippet.slice(from, to), snippet.slice(to)];
}
