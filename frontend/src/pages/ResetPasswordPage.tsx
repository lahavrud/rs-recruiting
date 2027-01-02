import { type ChangeEvent, type FormEvent, useState } from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";

import Button from "@/components/ui/Button";
import Logo from "@/components/ui/Logo";
import { useAuth } from "@/hooks/useAuth";
import { useFetch } from "@/hooks/useFetch";
import { usePageTitle } from "@/hooks/usePageTitle";
import { resetPassword, validateResetToken } from "@/services/auth";
import { errorAlertCls, INPUT_CLS } from "@/styles/forms";
import { apiErrorKey } from "@/utils/apiError";
import { applyDraftReturnJobId } from "@/utils/applyDraft";
import { isPasswordTooLong } from "@/utils/passwordComplexity";

import AuthShell from "./components/AuthShell";

/**
 * Sign in after the reset, and back to the application that led here when
 * this tab still holds it (utils/applyDraft; memory only, so only when the
 * link was opened in the same tab: the emailed link usually opens a new one,
 * whose way back is the "check your email" page left in the first).
 */
function loginAfterReset(): string {
  const jobId = applyDraftReturnJobId();
  return jobId === null
    ? "/login"
    : `/login?redirect=${encodeURIComponent(`/jobs/${jobId}/apply`)}`;
}

/** The tab title follows the page's heading: a dead link, done, or the form. */
function resetTitleKey(tokenState: "checking" | "valid" | "invalid", isSuccess: boolean): string {
  if (tokenState === "invalid") return "auth:resetPassword.invalidToken.title";
  return isSuccess ? "auth:resetPassword.success.title" : "auth:resetPassword.title";
}

export default function ResetPasswordPage() {
  const { t } = useTranslation('auth');
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [fieldErrors, setFieldErrors] = useState({ password: "", confirm: "" });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [tokenInvalidated, setTokenInvalidated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { loading: checking, error: tokenError } = useFetch(async () => {
    if (!token) throw new Error("missing token");
    await validateResetToken(token);
  }, [token]);

  const tokenState: "checking" | "valid" | "invalid" =
    tokenInvalidated || tokenError ? "invalid" : checking ? "checking" : "valid";

  usePageTitle(t(resetTitleKey(tokenState, isSuccess)));

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  function validatePassword(v: string): string {
    if (!v) return t("auth:resetPassword.validation.passwordRequired");
    if (v.length < 8) return t("auth:resetPassword.validation.passwordMin");
    if (isPasswordTooLong(v)) return t("auth:resetPassword.validation.passwordTooLong");
    if (!/[A-Z]/.test(v)) return t("auth:resetPassword.validation.passwordUppercase");
    if (!/[a-z]/.test(v)) return t("auth:resetPassword.validation.passwordLowercase");
    if (!/\d/.test(v)) return t("auth:resetPassword.validation.passwordDigit");
    if (!/[^A-Za-z0-9]/.test(v))
      return t("auth:resetPassword.validation.passwordSpecial");
    return "";
  }

  function validateConfirm(v: string, pw: string): string {
    if (!v) return t("auth:resetPassword.validation.confirmRequired");
    if (v !== pw) return t("auth:resetPassword.validation.confirmMismatch");
    return "";
  }

  function handlePasswordChange(e: ChangeEvent<HTMLInputElement>) {
    setPassword(e.target.value);
    if (fieldErrors.password)
      setFieldErrors((prev) => ({ ...prev, password: "" }));
  }

  function handleConfirmChange(e: ChangeEvent<HTMLInputElement>) {
    setConfirm(e.target.value);
    if (fieldErrors.confirm)
      setFieldErrors((prev) => ({ ...prev, confirm: "" }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const errors = {
      password: validatePassword(password),
      confirm: validateConfirm(confirm, password),
    };
    setFieldErrors(errors);
    if (errors.password || errors.confirm) return;

    setIsSubmitting(true);
    setError(null);
    try {
      await resetPassword(token!, password);
      setIsSuccess(true);
    } catch (err) {
      if (axios.isAxiosError(err)) {
        const status = err.response?.status;
        // 400 here means the token was valid at page-load but expired or got
        // used between then and submit — same UX as a stale link on arrival.
        if (status === 400) setTokenInvalidated(true);
        else if (status === 429) {
          setError(t(apiErrorKey(err, { 429: "auth:resetPassword.errors.tooManyAttempts" })));
        } else if (status === 422) {
          const detail = err.response?.data?.detail;
          const errs = Array.isArray(detail) ? detail : [];
          const pwErr = errs.find((e: { loc?: string[] }) =>
            e.loc?.includes("new_password"),
          );
          if (pwErr)
            setFieldErrors((prev) => ({
              ...prev,
              password: t("auth:resetPassword.validation.passwordComplexity"),
            }));
          else setError(t("auth:resetPassword.errors.failed"));
        } else if (status !== undefined && status >= 500) {
          // Outage → "service unavailable, try again shortly" (apiErrorKey).
          setError(t(apiErrorKey(err)));
        } else setError(t("auth:resetPassword.errors.failed"));
      } else {
        setError(t("auth:resetPassword.errors.unexpected"));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  if (tokenState === "checking") {
    return (
      <AuthShell className="">
        <p className="text-sm text-white/50">{t("auth:resetPassword.checking")}</p>
      </AuthShell>
    );
  }

  if (tokenState === "invalid") {
    return (
      <AuthShell>
        <div className="w-full max-w-md rounded-xl border border-warning/30 bg-card p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-warning/30 bg-warning/10 text-lg text-warning">
            ✕
          </div>
          <h1 className="mt-5 text-lg font-semibold text-white/90">
            {t("auth:resetPassword.invalidToken.title")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/50">
            {t("auth:resetPassword.invalidToken.message")}
          </p>
          <Button
            variant="ghost"
            size="lg"
            className="mt-7"
            onClick={() => navigate("/forgot-password")}
          >
            {t("auth:resetPassword.invalidToken.requestNew")}
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (isSuccess) {
    return (
      <AuthShell>
        <div className="w-full max-w-md rounded-xl border border-success/20 bg-success/8 p-10 text-center">
          <div className="flex justify-center">
            <Logo size={32} />
          </div>
          <div className="mx-auto mt-6 flex h-12 w-12 items-center justify-center rounded-full border border-success/30 bg-success/10 text-lg text-success">
            ✓
          </div>
          <h1 className="mt-5 text-lg font-semibold text-white/90">
            {t("auth:resetPassword.success.title")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/50">
            {t("auth:resetPassword.success.message")}
          </p>
          <Button
            variant="primary"
            size="lg"
            className="mt-7"
            onClick={() => navigate(loginAfterReset())}
          >
            {t("auth:resetPassword.success.loginButton")}
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="w-full max-w-sm space-y-8 rounded-xl border border-white/10 border-t-copper/50 bg-card sm:max-w-md">
        <div className="px-6 pt-8 text-center sm:px-8">
          <div className="flex justify-center">
            <Logo size={36} />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-white/85">
            {t("auth:resetPassword.title")}
          </h1>
          <p className="mt-2 text-sm text-white/50">
            {t("auth:resetPassword.subtitle")}
          </p>
        </div>

        <form className="space-y-5 px-6 sm:px-8" onSubmit={handleSubmit} noValidate>
          {error && <div className={errorAlertCls}>{error}</div>}

          <div>
            <label htmlFor="password" className="block text-sm text-white/50">
              {t("auth:resetPassword.passwordLabel")}
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              value={password}
              onChange={handlePasswordChange}
              onBlur={(e) =>
                setFieldErrors((prev) => ({
                  ...prev,
                  password: validatePassword(e.target.value),
                }))
              }
              className={`mt-1 ${INPUT_CLS}`}
              autoComplete="new-password"
            />
            {fieldErrors.password && (
              <p className="mt-1 text-xs text-danger">{fieldErrors.password}</p>
            )}
          </div>

          <div>
            <label htmlFor="confirm" className="block text-sm text-white/50">
              {t("auth:resetPassword.confirmLabel")}
            </label>
            <input
              id="confirm"
              name="confirm"
              type="password"
              required
              value={confirm}
              onChange={handleConfirmChange}
              onBlur={(e) =>
                setFieldErrors((prev) => ({
                  ...prev,
                  confirm: validateConfirm(e.target.value, password),
                }))
              }
              className={`mt-1 ${INPUT_CLS}`}
              autoComplete="new-password"
            />
            {fieldErrors.confirm && (
              <p className="mt-1 text-xs text-danger">{fieldErrors.confirm}</p>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={isSubmitting}
            className="w-full"
          >
            {isSubmitting
              ? t("auth:resetPassword.submittingText")
              : t("auth:resetPassword.submitText")}
          </Button>
        </form>

        <p className="px-6 pb-8 text-center text-sm text-white/50 sm:px-8">
          <Link to="/login" className="text-copper transition hover:text-gold">
            {t("auth:resetPassword.backToLogin")}
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
