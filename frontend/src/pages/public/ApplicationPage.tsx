import {
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";

import SeoHead from "@/components/ui/SeoHead";
import { SITE_URL } from "@/components/ui/SeoHeadUtils";
import { useAuth } from "@/hooks/useAuth";
import { useFetch } from "@/hooks/useFetch";
import { useResetOnTrigger } from "@/hooks/useResetOnTrigger";
import { getMe as getCandidateMe, type CandidateMeRead } from "@/services/candidate";
import { getPublicJob, submitApplication } from "@/services/jobs";
import { errorAlertBaseCls } from "@/styles/forms";
import type { CandidateApplicationForm } from "@/types/candidates";
import { UserRole } from "@/types/enums";
import type { JobPublicRead } from "@/types/jobs";
import { trackEvent } from "@/utils/analytics";
import { focusFirstError } from "@/utils/focusFirstError";
import {
  RESUME_ALLOWED_EXTENSIONS,
  RESUME_MAX_FILE_SIZE_BYTES,
  RESUME_MAX_FILE_SIZE_MB,
} from "@/utils/resume";

import AccountExists from "./components/AccountExists";
import AlreadyApplied from "./components/AlreadyApplied";
import ApplicationStatus from "./components/ApplicationStatus";
import {
  applyFieldErrors,
  applyRefusal,
  checkClaimPasswords,
  normalizeLinkedInUrl,
  STEP_HEADING_ID,
  validateField,
  describeServerError,
  missingConsentOf,
  type ApplyRefusal,
  type ClaimSubmitError,
} from "./components/applicationUtils";
import ClaimAccountSection from "./components/ClaimAccountSection";
import IdentityStep from "./components/IdentityStep";
import JobApplicationHeader from "./components/JobApplicationHeader";
import { PrivacyModal, TermsModal } from "./components/LegalModals";
import QuestionsStep from "./components/QuestionsStep";
import ResumeStep from "./components/ResumeStep";
import StepNav from "./components/StepNav";
import Stepper from "./components/Stepper";
import SuccessScreen from "./components/SuccessScreen";
import { useKeepApplyDraft, useRestoredApplyDraft } from "./components/useApplyDraft";


const TOTAL_STEPS = 3;
type Step = 1 | 2 | 3;

const EMPTY_FORM: Omit<CandidateApplicationForm, "job_id"> = {
  full_name: "",
  email: "",
  phone: "",
  linkedin_url: "",
  service_concept: "",
  salary_expectations: "",
  growth_area: "",
  strength: "",
};

const STEP_1_FIELDS = ["full_name", "email", "phone", "linkedin_url"] as const;
const STEP_3_FIELDS = [
  "service_concept",
  "salary_expectations",
  "strength",
  "growth_area",
] as const;
const STEP_NAME_KEYS = { 1: "identity", 2: "resume", 3: "questions" } as const;
// Visual order of step 3, for focusing the first invalid field on submit.
const STEP_3_FOCUS_ORDER = [
  ...STEP_3_FIELDS,
  "terms",
  "privacy",
  "claim_password",
  "claim_password_confirm",
] as const;

// ── Page ──────────────────────────────────────────────────────────────────

export default function ApplicationPage() {
  const { t } = useTranslation("publicJobs");
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const jobId = id !== undefined ? Number.parseInt(id, 10) : NaN;

  const { user } = useAuth();
  // Logged-in candidate: their session email is the canonical email — the
  // backend ignores the form field, and we hide consent + the claim toggle
  // since consent was captured at activation (Sprint 11 / #605, #606).
  const isLoggedInCandidate = user?.role === UserRole.CANDIDATE;
  const loggedInCandidateEmail = isLoggedInCandidate ? user.email : null;
  const sessionEmail = user?.email ?? null;
  // The form as it was left, on Back to it or after signing in from the
  // account-exists page (utils/applyDraft: memory only, read once).
  const draft = useRestoredApplyDraft(jobId, { email: sessionEmail, isCandidate: isLoggedInCandidate });

  const [form, setForm] = useState<Omit<CandidateApplicationForm, "job_id">>(() => {
    const start = draft?.form ?? EMPTY_FORM;
    return loggedInCandidateEmail !== null ? { ...start, email: loggedInCandidateEmail } : start;
  });
  // Anonymous-only claim toggle: when checked we send password +
  // password_confirm with the apply submission.
  const [isClaimingAccount, setIsClaimingAccount] = useState(false);
  const [claimPassword, setClaimPassword] = useState("");
  const [claimPasswordConfirm, setClaimPasswordConfirm] = useState("");
  const [claimError, setClaimError] = useState<ClaimSubmitError | null>(null);
  const [resumeFile, setResumeFile] = useState<File | null>(draft?.resumeFile ?? null);
  const [resumeError, setResumeError] = useState<string | null>(null);
  // Sprint 11 PR B: logged-in candidates can apply with their existing
  // profile-resume snapshot (no re-upload). When this is set and the user
  // hasn't picked a new file, we submit without a `resume` part and the
  // backend reuses `CandidateProfile.resume_path`.
  const [savedResumeFilename, setSavedResumeFilename] = useState<string | null>(
    null,
  );
  const [isProfilePrefilled, setIsProfilePrefilled] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // A 409 that a field error can't fix (applied already, or the address has an
  // account): a page saying what to do next replaces the form.
  const [refusal, setRefusal] = useState<ApplyRefusal | null>(draft?.refusal ?? null);
  const submitErrorRef = useRef<HTMLDivElement>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [isPrivacyAccepted, setIsPrivacyAccepted] = useState(draft?.isPrivacyAccepted ?? false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isTermsAccepted, setIsTermsAccepted] = useState(draft?.isTermsAccepted ?? false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);

  // Wizard state — track current step + the highest step reached so the
  // stepper only lets candidates jump back to steps they've completed.
  const [step, setStep] = useState<Step>(draft?.step ?? 1);
  const [maxStep, setMaxStep] = useState<Step>(draft?.maxStep ?? 1);

  // Kept when the form is left (memory only), so Back brings it back.
  const kept = { form, resumeFile, step, maxStep, isPrivacyAccepted, isTermsAccepted, refusal };
  useKeepApplyDraft(jobId, sessionEmail, isSuccess, kept);

  // ── Validation ──────────────────────────────────────────────────────────

  /** `focusInvalid`: on failure, scroll to and focus the first invalid field. */
  function validateStep(target: Step, focusInvalid = false): boolean {
    const errors: Record<string, string> = { ...fieldErrors };
    let ok = true;

    if (target === 1) {
      for (const name of STEP_1_FIELDS) {
        // A logged-in candidate's email is read-only here and the backend
        // overrides the form value with their session email, so never gate the
        // wizard on it — local form state can be momentarily empty (the email
        // resolves async), which would trap the user behind a field they can't
        // edit.
        if (name === "email" && isLoggedInCandidate) {
          delete errors.email;
          continue;
        }
        const err = validateField(t, name, form[name] ?? "");
        if (err) {
          errors[name] = err;
          ok = false;
        } else {
          delete errors[name];
        }
      }
      setFieldErrors(errors);
      if (!ok && focusInvalid) focusFirstError(errors, STEP_1_FIELDS);
      return ok;
    }

    if (target === 2) {
      // A new upload OR the saved-profile-resume affordance both satisfy
      // the "every live application has a resume" backend rule.
      let error = resumeError;
      if (!resumeFile && !savedResumeFilename) {
        error = t("publicJobs:application.resumeErrors.required");
        setResumeError(error);
      }
      if (error && focusInvalid) focusFirstError({ resume: error }, ["resume"]);
      return !error;
    }

    // Step 3 fields are optional — only validate maxlen + consent.
    for (const name of STEP_3_FIELDS) {
      const err = validateField(t, name, form[name] ?? "");
      if (err) {
        errors[name] = err;
        ok = false;
      } else {
        delete errors[name];
      }
    }
    // Consent only validated on the anonymous path — logged-in candidates
    // already accepted at activation time (Sprint 11 / #605).
    if (!isLoggedInCandidate) {
      if (!isPrivacyAccepted) {
        errors.privacy = t("publicJobs:application.validation.privacyRequired");
        ok = false;
      } else {
        delete errors.privacy;
      }
      if (!isTermsAccepted) {
        errors.terms = t("publicJobs:application.validation.termsRequired");
        ok = false;
      } else {
        delete errors.terms;
      }
    } else {
      delete errors.privacy;
      delete errors.terms;
    }
    setFieldErrors(errors);
    if (!ok && focusInvalid) focusFirstError(errors, STEP_3_FOCUS_ORDER);
    return ok;
  }

  // Ticking a consent box (directly, or with the accept button under its full
  // text) clears that box's submit error, so the bar's message goes with it.
  function acceptConsent(name: "terms" | "privacy", isAccepted: boolean) {
    if (name === "terms") setIsTermsAccepted(isAccepted);
    else setIsPrivacyAccepted(isAccepted);
    if (isAccepted && fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    }
  }

  // Closing a consent's full text hands focus back to the consent: to the box
  // it just ticked after an accept, or to the link that opened it. Left
  // alone, focus fell to <body> and the next Tab started over at the top.
  function closeConsentText(name: "terms" | "privacy", isAccepted: boolean) {
    if (isAccepted) acceptConsent(name, true);
    if (name === "terms") setIsTermsOpen(false);
    else setIsPrivacyOpen(false);
    const target = isAccepted ? "input[type=checkbox]" : "button";
    document.querySelector<HTMLElement>(`[data-field="${name}"] ${target}`)?.focus();
  }

  function handleBlur(e: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { name } = e.target;
    let { value } = e.target;
    // Show the candidate the https:// form we'll actually save.
    if (name === "linkedin_url") {
      value = normalizeLinkedInUrl(value);
      setForm((prev) => ({ ...prev, linkedin_url: value }));
    }
    const error = validateField(t, name, value);
    setFieldErrors((prev) => ({ ...prev, [name]: error || "" }));
  }

  function handleChange(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    }
  }

  // Lock body scroll when any legal modal is open
  useEffect(() => {
    document.body.style.overflow = isPrivacyOpen || isTermsOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isPrivacyOpen, isTermsOpen]);

  // ── Job fetch ───────────────────────────────────────────────────────────

  useEffect(() => {
    if (!Number.isFinite(jobId)) navigate("/jobs", { replace: true });
  }, [jobId, navigate]);

  const {
    data: job,
    loading: isJobLoading,
    error: jobFetchError,
    reload: reloadJob,
  } = useFetch<
    JobPublicRead | null
  >(async () => {
    if (!Number.isFinite(jobId)) return null;
    return getPublicJob(jobId);
  }, [jobId]);

  const isJobNotFound =
    axios.isAxiosError(jobFetchError) && jobFetchError.response?.status === 404;

  // Logged-in candidate: prefill identity + autofill fields from
  // /api/candidate/me so they don't retype data they already gave us. If
  // the profile already has a resume_path, expose the "use saved resume"
  // affordance — submitting without a new file lets the backend reuse the
  // existing snapshot (PR B / backend resume_required fallback). Failure is
  // non-fatal — the form still works without prefill — so the fetch
  // swallows its own error and resolves `null`.
  const { data: candidateMe } = useFetch<CandidateMeRead | null>(async () => {
    if (!isLoggedInCandidate) return null;
    try {
      return await getCandidateMe();
    } catch {
      return null;
    }
  }, [isLoggedInCandidate]);

  useResetOnTrigger(candidateMe, () => {
    setForm((prev) => ({
      ...prev,
      full_name: candidateMe!.full_name || prev.full_name,
      email: candidateMe!.email || prev.email,
      phone: candidateMe!.phone ?? prev.phone,
      linkedin_url: candidateMe!.linkedin_url ?? prev.linkedin_url,
    }));
    if (candidateMe!.resume_path) {
      setSavedResumeFilename(candidateMe!.resume_path.split("/").pop() ?? "resume");
    }
    setIsProfilePrefilled(true);
  });

  // A logged-in candidate's email is owned by their session (read-only in the
  // form, authoritative on the backend). Mirror it into form state as soon as
  // it resolves so the field never renders empty: when the page mounts with an
  // expired access token, `user` — and its email — only becomes available after
  // the refresh probe, which is after `form`'s initial state was seeded.
  useResetOnTrigger(loggedInCandidateEmail, () => {
    setForm((prev) =>
      prev.email === loggedInCandidateEmail
        ? prev
        : { ...prev, email: loggedInCandidateEmail! },
    );
  });

  useEffect(() => {
    // An already-applied candidate gets the notice below, not the wizard.
    if (!job || job.my_application) return;
    trackEvent("apply_start", { job_id: job.id, job_title: job.title });
  }, [job]);

  // ── Resume handling (drag-drop + click) ─────────────────────────────────

  function ingestResume(file: File | null) {
    setResumeError(null);
    if (!file) {
      setResumeFile(null);
      return;
    }
    const ext = "." + file.name.split(".").pop()?.toLowerCase();
    if (!(RESUME_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)) {
      setResumeError(t("publicJobs:application.resumeErrors.invalidExtension"));
      return;
    }
    if (file.size > RESUME_MAX_FILE_SIZE_BYTES) {
      setResumeError(
        t("publicJobs:application.resumeErrors.fileTooBig", {
          maxSize: RESUME_MAX_FILE_SIZE_MB,
        }),
      );
      return;
    }
    setResumeFile(file);
  }

  function handleResumeChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    ingestResume(file);
    // Reset the input so the same file can be re-picked after a remove.
    e.target.value = "";
  }

  function clearResume() {
    setResumeFile(null);
    setResumeError(null);
  }

  // ── Step navigation ─────────────────────────────────────────────────────

  // A step change the candidate asked for (continue, back, the stepper) moves
  // focus to the new step's heading, so a screen reader says where they are;
  // focus left on "המשך" announced nothing. A step change forced by a failed
  // check instead focuses the invalid field (`validateStep(…, true)`).
  // A form restored by Back or after signing in announces its step too,
  // once the job has loaded and the form is there.
  const isHeadingFocusPending = useRef(draft !== null && draft.refusal === null);
  useEffect(() => {
    const heading = document.getElementById(STEP_HEADING_ID);
    if (!isHeadingFocusPending.current || !heading) return;
    isHeadingFocusPending.current = false;
    heading.focus({ preventScroll: true });
  }, [step, job]);

  function goToStep(target: Step) {
    isHeadingFocusPending.current = true;
    setStep(target);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleNext() {
    if (!validateStep(step, true)) return;
    const next = Math.min(step + 1, TOTAL_STEPS) as Step;
    goToStep(next);
    if (next > maxStep) setMaxStep(next);
  }

  function handleBack() {
    if (step > 1) goToStep((step - 1) as Step);
  }

  function jumpTo(target: Step) {
    if (target === step || target > maxStep) return;
    // Backward jumps are always free — the user can edit any reached step.
    if (target < step) {
      goToStep(target);
      return;
    }
    // Forward jumps must clear validation for every intermediate step;
    // otherwise the candidate could re-break a field on step 1, click
    // step 3 in the stepper, and skip past the invalid state.
    for (let s = step; s < target; s++) {
      if (!validateStep(s as Step, true)) {
        setStep(s as Step);
        return;
      }
    }
    goToStep(target);
  }

  // The form's onSubmit is ONLY allowed to perform the real network submit,
  // and only when we're on the final step. Any other submit-shaped event
  // (a stray Enter keypress, a future button that forgets type="button",
  // an implicit single-control form submission, etc.) is swallowed. This
  // is intentional belt-and-braces: a previous version routed non-final
  // submits through handleNext, which caused the wizard to surprise-submit
  // when transitioning between steps.
  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    if (step !== TOTAL_STEPS) return;
    void doFinalSubmit();
  }

  async function doFinalSubmit() {
    if (!Number.isFinite(jobId)) return;
    // Hard guard — isSubmitting from anywhere other than the final step is a
    // bug. Bail out instead of POSTing a half-filled application.
    if (step !== TOTAL_STEPS) return;
    // Re-validate everything before final submit.
    if (!validateStep(1, true)) {
      setStep(1);
      return;
    }
    if (!validateStep(2, true)) {
      setStep(2);
      return;
    }
    if (!validateStep(3, true)) return;

    // Client-side guard for the claim password fields before the multipart
    // submission. The backend re-validates on the same source-of-truth.
    // The submit button lives in the sticky bar at the bottom of the screen
    // while these fields sit far above it, so a failure must move the
    // candidate to the field, not just render text there.
    if (!isLoggedInCandidate && isClaimingAccount) {
      const claimErr = checkClaimPasswords(t, claimPassword, claimPasswordConfirm);
      setClaimError(claimErr);
      if (claimErr) {
        focusFirstError({ [claimErr.field]: claimErr.message }, STEP_3_FOCUS_ORDER);
        return;
      }
    }

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      await submitApplication(jobId, form, resumeFile, {
        password:
          !isLoggedInCandidate && isClaimingAccount && claimPassword
            ? claimPassword
            : null,
      });
      trackEvent("apply_submit", { job_id: jobId, job_title: job?.title ?? "" });
      setIsSuccess(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      // A 409 for an application already sent. A signed-in candidate with
      // one still new goes straight to its editor. Anyone else gets the
      // already-applied screen: a guest's editor is behind a login they do
      // not have, and a locked application has no editor at all. A guest
      // whose address has an account gets the page with the way in; the
      // server refuses only a guest for that, so anyone else falls through
      // to the field error below.
      const refused = applyRefusal(err, form.email);
      if (refused?.kind === "duplicate" && refused.editable && isLoggedInCandidate) {
        navigate(`/candidate/applications/${refused.applicationId}`);
        return;
      }
      if (refused && !(refused.kind === "accountExists" && isLoggedInCandidate)) {
        setRefusal(refused);
        window.scrollTo({ top: 0 });
        return;
      }
      // A refusal the server pins on a field is shown under that field, on
      // its step, and focus goes there, like a client-side check.
      const pinned = applyFieldErrors(t, err);
      if (pinned.length > 0) {
        showServerFieldErrors(pinned);
        return;
      }
      setSubmitError(describeServerError(t, err));
      // The alert renders at the top of the form, far above the sticky submit
      // button the candidate just pressed: bring it into view.
      requestAnimationFrame(() => {
        submitErrorRef.current?.focus({ preventScroll: true });
        submitErrorRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function showServerFieldErrors(pinned: ReturnType<typeof applyFieldErrors>) {
    const first = pinned[0];
    const errors: Record<string, string> = {};
    for (const { field, message } of pinned) {
      if (field === "resume") setResumeError(message);
      else if (field === "claim_password_confirm") setClaimError({ field, message });
      else errors[field] = message;
    }
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    if (first.step !== step) setStep(first.step);
    focusFirstError(
      Object.fromEntries(pinned.map(({ field, message }) => [field, message])),
      pinned.map(({ field }) => field),
    );
  }

  // Back to the wizard, everything kept, on step 1's email field.
  function retryWithAnotherEmail() {
    setRefusal(null);
    setStep(1);
    requestAnimationFrame(() => document.getElementById("email")?.focus());
  }

  // ── Early returns ───────────────────────────────────────────────────────

  if (isJobLoading || jobFetchError) {
    return (
      <ApplicationStatus
        isLoading={isJobLoading}
        hasError={!!jobFetchError}
        isNotFound={isJobNotFound}
        onRetry={reloadJob}
      />
    );
  }

  // The job page offers "edit my application" for this case; a candidate who
  // reaches the apply URL anyway (an old link, Back) must not get a blank
  // form that the server only refuses after all three steps.
  if (job?.my_application && !isSuccess) {
    return (
      <AlreadyApplied
        jobId={job.id}
        jobTitle={job.title}
        applicationId={job.my_application.id}
        isEditable={job.my_application.editable}
        isSignedIn={isLoggedInCandidate}
        email={loggedInCandidateEmail ?? undefined}
      />
    );
  }

  if (job && refusal?.kind === "duplicate") {
    return (
      <AlreadyApplied
        jobId={job.id}
        jobTitle={job.title}
        applicationId={refusal.applicationId}
        isEditable={refusal.editable}
        isSignedIn={isLoggedInCandidate}
        email={form.email.trim() || undefined}
      />
    );
  }

  if (job && refusal?.kind === "accountExists") {
    return (
      <AccountExists jobId={job.id} email={refusal.email} onUseAnotherEmail={retryWithAnotherEmail} />
    );
  }

  if (isSuccess) {
    const success = { job, isClaimingAccount, isSignedIn: isLoggedInCandidate, email: form.email.trim() };
    return <SuccessScreen {...success} />;
  }

  // ── Main render ─────────────────────────────────────────────────────────

  // Echoed in the sticky bar next to the submit button, where the candidate
  // is looking when a submit is refused.
  const hasStep3Error =
    step === TOTAL_STEPS &&
    (claimError !== null || STEP_3_FOCUS_ORDER.some((name) => fieldErrors[name]));

  // Said next to the submit button before it is pressed: the consents are the
  // only required part of step 3 and they sit far above the sticky bar.
  const missingConsent =
    step !== TOTAL_STEPS || isLoggedInCandidate
      ? null
      : missingConsentOf(isTermsAccepted, isPrivacyAccepted);

  // The tab title names the step too, so it changes as the candidate moves on.
  const stepTitle = `${t("publicJobs:application.steps.indicator", {
    current: step,
    total: TOTAL_STEPS,
  })}: ${t(`publicJobs:application.steps.${STEP_NAME_KEYS[step]}`)}`;

  const stepHint =
    step === 1
      ? t("publicJobs:application.identityStepHint")
      : step === 2
        ? t("publicJobs:application.resumeStepHint")
        : null;

  return (
    /* full-width bg; StepNav siblings here are sticky-until-parent-ends */
    <div className="flex min-h-screen flex-col bg-page">
    <div className="flex-1 overflow-auto">
    <div className="mx-auto max-w-2xl px-6 pt-24 pb-8">
      <SeoHead
        title={`${stepTitle} · ${
          job
            ? `${t("publicJobs:application.applyFor")} ${job.title}`
            : t("publicJobs:application.applyFor")
        }`}
        description={`${t("publicJobs:application.applyFor")}${job ? ` ${job.title}` : ""} ב-RS Recruiting.`}
        canonical={`${SITE_URL}/jobs/${jobId}/apply`}
        noIndex
      />

      <JobApplicationHeader job={job} jobId={jobId} />

      <Stepper step={step} maxStep={maxStep} onJump={jumpTo} />

      <form id="apply-form" onSubmit={handleFormSubmit} className="mt-8 space-y-6" noValidate>
        {isLoggedInCandidate && isProfilePrefilled && (
          <div className="flex items-center gap-2 rounded-lg border border-copper/20 bg-copper/5 px-3 py-2 text-xs text-white/70">
            <span className="rounded-sm bg-copper/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-copper-light">
              {t("publicJobs:application.prefilledTag")}
            </span>
            <span className="truncate">
              {t("publicJobs:application.prefilledHint", { email: loggedInCandidateEmail })}
            </span>
          </div>
        )}

        {submitError && (
          <div
            ref={submitErrorRef}
            role="alert"
            tabIndex={-1}
            className={`${errorAlertBaseCls} p-4 outline-none`}
          >
            {submitError}
          </div>
        )}

        {stepHint && (
          <p className="text-sm leading-relaxed text-white/50">{stepHint}</p>
        )}

        <div key={step} className="page-enter">
          {step === 1 && (
            <IdentityStep
              form={form}
              fieldErrors={fieldErrors}
              onChange={handleChange}
              onBlur={handleBlur}
              isEmailReadOnly={isLoggedInCandidate}
            />
          )}
          {step === 2 && (
            <ResumeStep
              file={resumeFile}
              error={resumeError}
              savedResumeFilename={savedResumeFilename}
              onFile={ingestResume}
              onPick={handleResumeChange}
              onClear={clearResume}
              onClearSaved={() => setSavedResumeFilename(null)}
            />
          )}
          {step === 3 && (
            <>
              <QuestionsStep
                form={form}
                fieldErrors={fieldErrors}
                onChange={handleChange}
                onBlur={handleBlur}
                isPrivacyAccepted={isPrivacyAccepted}
                onPrivacyChange={(v) => acceptConsent("privacy", v)}
                onPrivacyOpen={() => setIsPrivacyOpen(true)}
                isTermsAccepted={isTermsAccepted}
                onTermsChange={(v) => acceptConsent("terms", v)}
                onTermsOpen={() => setIsTermsOpen(true)}
                isConsentHidden={isLoggedInCandidate}
              />
              {!isLoggedInCandidate && (
                <ClaimAccountSection
                  isEnabled={isClaimingAccount}
                  onToggle={(v) => {
                    setIsClaimingAccount(v);
                    setClaimError(null);
                  }}
                  password={claimPassword}
                  onPasswordChange={(v) => {
                    setClaimPassword(v);
                    setClaimError(null);
                  }}
                  passwordConfirm={claimPasswordConfirm}
                  onPasswordConfirmChange={(v) => {
                    setClaimPasswordConfirm(v);
                    setClaimError(null);
                  }}
                  error={claimError}
                />
              )}
            </>
          )}
        </div>

      </form>


      {isPrivacyOpen && (
        <PrivacyModal
          onClose={() => closeConsentText("privacy", false)}
          onAccept={() => closeConsentText("privacy", true)}
        />
      )}
      {isTermsOpen && (
        <TermsModal
          onClose={() => closeConsentText("terms", false)}
          onAccept={() => closeConsentText("terms", true)}
        />
      )}
    </div>
    </div>

    {/* StepNav — sticky bottom-0 INSIDE bg-page div, so it naturally stops
        at the footer (sticky can't extend past its parent's bounds).
        Full-width because it's inside the full-width bg-page wrapper.      */}
    <StepNav
      step={step}
      isSubmitting={isSubmitting}
      onBack={handleBack}
      onNext={handleNext}
      blockedMessage={
        hasStep3Error ? t("publicJobs:application.validation.fixBeforeSubmit") : null
      }
      hint={missingConsent ? t(`publicJobs:application.consentMissing.${missingConsent}`) : null}
    />
    </div>
  );
}
