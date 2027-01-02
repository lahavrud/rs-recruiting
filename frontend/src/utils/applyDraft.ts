/**
 * An apply form left half-way, kept so the browser's Back brings it back: a
 * guest refused because the address has an account follows "שכחת סיסמה?" or
 * "התחברות", presses Back, and used to find step 1 empty with no CV (#1366).
 *
 * Memory only, like utils/authPrefill: the draft holds a person's details and
 * their CV file, so it never goes to localStorage, sessionStorage, the URL or
 * history state (React Router keeps router state in `history.state`, which
 * GA4's history listener copies into the dataLayer). A reload loses it, and
 * that is accepted.
 *
 * One draft per job, taken on the next visit to that job's form (read once),
 * gone after DRAFT_TTL_MS, on a successful submit and on logout.
 */
import type { CandidateApplicationForm } from "@/types/candidates";

export type ApplyStep = 1 | 2 | 3;

/**
 * A 409 that no field can fix, so a page replaces the wizard: the job already
 * has an application from this address (`duplicate`; `editable` while it is
 * still new), or a guest typed the address of a candidate account. Defined
 * here so a draft can come back to that page; the apply form's helpers
 * (`applicationUtils`) re-export it.
 */
export type ApplyRefusal =
  | { kind: "duplicate"; applicationId: number | null; editable: boolean }
  | { kind: "accountExists"; email: string };

export interface ApplyDraft {
  form: Omit<CandidateApplicationForm, "job_id">;
  resumeFile: File | null;
  step: ApplyStep;
  maxStep: ApplyStep;
  isPrivacyAccepted: boolean;
  isTermsAccepted: boolean;
  refusal: ApplyRefusal | null;
}

interface StoredDraft {
  draft: ApplyDraft;
  /** The history entry (`location.key`) the form was left from: only Back/Forward to it restores. */
  entryKey: string;
  /** Who was signed in when it was left (their address), or null for a guest. */
  owner: string | null;
  savedAt: number;
}

/** Long enough to reset a password and come back, short enough not to linger on a shared computer. */
export const DRAFT_TTL_MS = 1_800_000; // 30 minutes

const drafts = new Map<number, StoredDraft>();

function dropExpired(now: number): void {
  for (const [jobId, kept] of drafts) {
    if (now - kept.savedAt > DRAFT_TTL_MS) drafts.delete(jobId);
  }
}

export function keepApplyDraft(
  jobId: number,
  draft: ApplyDraft,
  where: { entryKey: string; owner: string | null },
): void {
  if (!Number.isSafeInteger(jobId) || jobId <= 0) return;
  const now = Date.now();
  dropExpired(now);
  drafts.set(jobId, { draft, ...where, savedAt: now });
}

/** Forgets the job's draft (taken by a visit, or the application was sent). */
export function clearApplyDraft(jobId: number): void {
  drafts.delete(jobId);
}

/** Forgets every draft: on logout. */
export function clearApplyDrafts(): void {
  drafts.clear();
}

const sameAddress = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

interface Arrival {
  /** The history entry the form mounts on. */
  entryKey: string;
  /** Arrived by Back/Forward (a POP), not a link or a redirect. */
  isHistoryMove: boolean;
  /** The signed-in user's address, or null for a guest. */
  session: string | null;
  isCandidate: boolean;
}

/**
 * What a mounting form restores, without taking it (a render may run twice;
 * the form clears the job's draft after mounting):
 *
 * - Back/Forward to the entry it was left from, by the same person: the form
 *   exactly as it was left, the refusal page included.
 * - A guest refused because the address has an account, now signed in as that
 *   account (the refusal's sign-in or reset led here): the answers and the CV,
 *   without the refusal, which no longer applies.
 * - Anything else, a fresh visit included: nothing.
 */
export function peekApplyDraft(jobId: number, arrival: Arrival): ApplyDraft | null {
  const kept = drafts.get(jobId);
  if (!kept || Date.now() - kept.savedAt > DRAFT_TTL_MS) return null;
  const { draft, entryKey, owner } = kept;
  if (
    arrival.isHistoryMove &&
    entryKey === arrival.entryKey &&
    owner === arrival.session
  ) {
    return draft;
  }
  const refused = draft.refusal;
  if (
    owner === null &&
    refused?.kind === "accountExists" &&
    arrival.isCandidate &&
    arrival.session !== null &&
    sameAddress(refused.email, arrival.session)
  ) {
    return { ...draft, refusal: null };
  }
  return null;
}

/**
 * Where a password reset should send its sign-in back to: the form of a job
 * whose guest draft is waiting at the account-exists page, or null. Only this
 * tab knows (the emailed link opens a new one, with none).
 */
export function applyDraftReturnJobId(): number | null {
  dropExpired(Date.now());
  let newest: { jobId: number; savedAt: number } | null = null;
  for (const [jobId, kept] of drafts) {
    if (kept.owner !== null || kept.draft.refusal?.kind !== "accountExists") continue;
    if (!newest || kept.savedAt > newest.savedAt)
      newest = { jobId, savedAt: kept.savedAt };
  }
  return newest?.jobId ?? null;
}
