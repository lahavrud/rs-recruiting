import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type FormEvent,
} from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { fieldErrorId, fieldErrorProps } from "@/components/ui/fieldA11y";
import FieldError from "@/components/ui/FieldError";
import Logo from "@/components/ui/Logo";
import { useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { ADMIN_HOME_PATH } from "@/services/api";
import { resendCandidateActivation } from "@/services/auth";
import { errorAlertCls, INPUT_CLS } from "@/styles/forms";
import { UserRole } from "@/types/enums";
import { apiErrorKey } from "@/utils/apiError";
import { clearAuthPrefillEmail, peekAuthPrefillEmail } from "@/utils/authPrefill";
import { focusFirstError } from "@/utils/focusFirstError";
import { retryAfterMinutes } from "@/utils/mfa";
import { EMAIL_RE, isSafeRedirect } from "@/utils/validators";

import AuthShell from "./components/AuthShell";
import MfaCodeStep, { type MfaRestartReason } from "./components/MfaCodeStep";

export default function LoginPage() {
  const { t } = useTranslation('auth');
  usePageTitle(t("auth:login.subtitle"));
  const { login, isAuthenticated, isInitializing, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queryRedirect = searchParams.get("redirect");
  const stateFrom = (location.state as { from?: string } | null)?.from;
  // Query param wins (email links); only allow relative paths to prevent open redirect.
  const requested =
    (isSafeRedirect(queryRedirect) ? queryRedirect : null) ??
    (isSafeRedirect(stateFrom) ? stateFrom : null);
  const from = requested ?? "/dashboard";
  // Admins (the only role with a code step) land on the jobs home, not a hop through /dashboard's redirect.
  const adminHome = requested ?? ADMIN_HOME_PATH;
  // The apply form's "this address has an account" page hands the address over
  // in memory (utils/authPrefill: never the URL or history state), so it needn't
  // be typed twice. Read once: a later visit starts empty.
  const [email, setEmail] = useState(peekAuthPrefillEmail);
  useEffect(clearAuthPrefillEmail, []);
  const [password, setPassword] = useState("");
  const [isRememberMeChecked, setIsRememberMeChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A refused sign-in names no field, so focus goes to the form's alert: otherwise it
  // falls to <body> and a keyboard user starts again from the top.
  const errorRef = useRef<HTMLDivElement>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({ email: "", password: "" });
  // When login fails with `account_pending_activation`, expose a resend link
  // tied to the email the user just entered. Cleared on next attempt.
  const [pendingActivationEmail, setPendingActivationEmail] = useState<string | null>(null);
  const [resendState, setResendState] = useState<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  // Set after a correct password for an MFA user: the code step replaces the form.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  // Back from the code step: refocus the password once its form has remounted.
  const passwordRef = useRef<HTMLInputElement>(null);
  const shouldFocusPasswordRef = useRef(false);
  useEffect(() => {
    if (mfaToken !== null || !shouldFocusPasswordRef.current) return;
    shouldFocusPasswordRef.current = false;
    passwordRef.current?.focus();
  }, [mfaToken]);

  async function handleResendActivation() {
    if (!pendingActivationEmail || resendState === "sending") return;
    setResendState("sending");
    try {
      await resendCandidateActivation(pendingActivationEmail);
      setResendState("sent");
    } catch {
      setResendState("error");
    }
  }

  function validateField(name: string, value: string): string {
    if (name === "email") {
      if (!value.trim()) return t("auth:login.validation.emailRequired");
      if (!EMAIL_RE.test(value)) return t("auth:login.validation.emailInvalid");
    }
    if (name === "password") {
      if (!value.trim()) return t("auth:login.validation.passwordRequired");
      if (value.length < 8) return t("auth:login.validation.passwordMin");
    }
    return "";
  }

  function validateForm(): boolean {
    const errors = {
      email: validateField("email", email),
      password: validateField("password", password),
    };
    setFieldErrors(errors);
    focusFirstError(errors, ["email", "password"]);
    return !errors.email && !errors.password;
  }

  function handleBlur(e: FocusEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    setFieldErrors((prev) => ({ ...prev, [name]: validateField(name, value) }));
  }

  function handleEmailChange(e: ChangeEvent<HTMLInputElement>) {
    setEmail(e.target.value);
    if (fieldErrors.email) setFieldErrors((prev) => ({ ...prev, email: "" }));
  }

  function handlePasswordChange(e: ChangeEvent<HTMLInputElement>) {
    setPassword(e.target.value);
    if (fieldErrors.password) setFieldErrors((prev) => ({ ...prev, password: "" }));
  }

  function handleMfaRestart(reason: MfaRestartReason, minutes?: number | null) {
    setMfaToken(null);
    setPassword("");
    shouldFocusPasswordRef.current = true;
    if (reason === "expired") setError(t("auth:login.mfa.errors.expired"));
    else if (reason === "locked" && minutes)
      setError(t("auth:login.mfa.errors.lockedFor", { count: minutes }));
    else if (reason === "locked") setError(t("auth:login.mfa.errors.locked"));
    else setError(null);
  }

  if (isInitializing) return null;
  // Signed in already (or just now, through the code step): an admin's home is /admin, so no hop through /dashboard.
  if (isAuthenticated) return <Navigate to={user?.role === UserRole.ADMIN ? adminHome : from} replace />;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPendingActivationEmail(null);
    setResendState("idle");
    if (!validateForm()) return;
    setIsSubmitting(true);
    try {
      const outcome = await login({ email, password, remember_me: isRememberMeChecked });
      if (outcome) {
        setMfaToken(outcome.mfaToken);
        return;
      }
      navigate(from, { replace: true });
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (status === 401) {
        const detail = (axios.isAxiosError(err) ? err.response?.data?.detail : "") as string;
        if (detail === "account_pending_activation") {
          setError(t("auth:login.errors.pendingActivation"));
          setPendingActivationEmail(email);
        } else if (detail === "account_pending_approval") {
          setError(t("auth:login.errors.pendingApproval"));
        } else if (detail === "account_inactive") {
          setError(t("auth:login.errors.accountInactive"));
        } else {
          setError(t("auth:login.errors.loginFailed"));
        }
      } else if (status === 429) {
        const minutes = retryAfterMinutes(err);
        setError(
          minutes
            ? t("auth:login.errors.tooManyAttemptsFor", { count: minutes })
            : t(apiErrorKey(err, { 429: "auth:login.errors.tooManyAttempts" })),
        );
      } else if (status !== undefined && status >= 500) {
        // A server outage must not read as bad credentials (2026-11-29: users
        // were told their password was wrong while the API was down).
        setError(t(apiErrorKey(err)));
      } else if (status !== undefined) {
        setError(t("auth:login.errors.loginFailed"));
      } else {
        setError(t("auth:login.errors.unexpectedError"));
      }
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <AuthShell>
      <div className="w-full max-w-sm space-y-8 rounded-xl border border-white/10 border-t-copper/50 bg-card sm:max-w-md">
        <div className="px-6 pt-8 text-center sm:px-8">
          <div className="flex justify-center">
            <Logo size={36} />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-white/85">
            {t("auth:login.subtitle")}
          </h1>
        </div>

        {mfaToken ? (
          <MfaCodeStep
            mfaToken={mfaToken}
            email={email}
            onDone={() => navigate(adminHome, { replace: true })}
            onRestart={handleMfaRestart}
          />
        ) : (
          // noValidate: the browser's own bubble ("Please fill out this field.", in the
          // browser's language) would block the Hebrew errors and the first-field focus.
          <form noValidate className="space-y-5 px-6 sm:px-8" onSubmit={handleSubmit}>
            {error && (
              <div ref={errorRef} role="alert" tabIndex={-1} className={`${errorAlertCls} outline-none`}>
                {error}
                {pendingActivationEmail && (
                  <div className="mt-2 text-xs text-white/60">
                    {resendState === "sent" ? (
                      <span>{t("auth:login.resendActivation.sent")}</span>
                    ) : resendState === "error" ? (
                      <span>{t("auth:login.resendActivation.error")}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleResendActivation}
                        disabled={resendState === "sending"}
                        className="text-copper underline transition hover:text-gold disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {resendState === "sending"
                          ? t("auth:login.resendActivation.sending")
                          : t("auth:login.resendActivation.cta")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label htmlFor="email" className="block text-sm text-white/50">
                  {t("auth:login.emailLabel")}
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={handleEmailChange}
                  onBlur={handleBlur}
                  className={`mt-1 ${INPUT_CLS}`}
                  placeholder={t("auth:login.emailPlaceholder")}
                  autoComplete="email"
                  {...fieldErrorProps("email", fieldErrors.email)}
                />
                <FieldError
                  id={fieldErrorId("email")}
                  error={fieldErrors.email}
                  className="mt-1 text-xs text-danger"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm text-white/50">
                  {t("auth:login.passwordLabel")}
                </label>
                <input
                  ref={passwordRef}
                  id="password"
                  name="password"
                  type="password"
                  required
                  value={password}
                  onChange={handlePasswordChange}
                  onBlur={handleBlur}
                  className={`mt-1 ${INPUT_CLS}`}
                  placeholder={t("auth:login.passwordPlaceholder")}
                  autoComplete="current-password"
                  {...fieldErrorProps("password", fieldErrors.password)}
                />
                <FieldError
                  id={fieldErrorId("password")}
                  error={fieldErrors.password}
                  className="mt-1 text-xs text-danger"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-white/50">
              <input
                type="checkbox"
                checked={isRememberMeChecked}
                onChange={(e) => setIsRememberMeChecked(e.target.checked)}
                className="h-4 w-4 cursor-pointer rounded border-white/20 bg-well accent-copper"
              />
              {t("auth:login.rememberMe")}
            </label>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-sm bg-action px-4 py-2.5 text-sm font-medium text-on-action transition hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isSubmitting ? t("auth:login.submittingText") : t("auth:login.submitText")}
            </button>
          </form>
        )}

        {/* On the code step the password is behind the user: no reset or signup. */}
        {!mfaToken && (
          <div className="space-y-2 px-6 pb-8 text-center text-sm text-white/50 sm:px-8">
            <p>
              <Link
                to="/forgot-password"
                className="text-copper transition hover:text-gold"
              >
                {t("auth:login.forgotPasswordLink")}
              </Link>
            </p>
            <p>
              {t("auth:login.candidateSignupPrompt")}{" "}
              <Link
                to="/register-candidate"
                className="text-copper underline decoration-copper/50 underline-offset-4 transition hover:text-gold hover:decoration-gold"
              >
                {t("auth:login.candidateSignupLink")}
              </Link>
            </p>
          </div>
        )}
      </div>
    </AuthShell>
  );
}
