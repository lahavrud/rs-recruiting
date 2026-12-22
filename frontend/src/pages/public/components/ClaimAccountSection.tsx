import { useState } from "react";

import { useTranslation } from "react-i18next";

import { INPUT_CLS } from "@/styles/forms";
import { checkPasswordComplexity } from "@/utils/passwordComplexity";

import type { ClaimSubmitError } from "./applicationUtils";

export default function ClaimAccountSection({
  isEnabled,
  onToggle,
  password,
  onPasswordChange,
  passwordConfirm,
  onPasswordConfirmChange,
  error,
}: {
  isEnabled: boolean;
  onToggle: (v: boolean) => void;
  password: string;
  onPasswordChange: (v: string) => void;
  passwordConfirm: string;
  onPasswordConfirmChange: (v: string) => void;
  /** Set by the parent's submit-time check; shown under the field it names. */
  error: ClaimSubmitError | null;
}) {
  const { t } = useTranslation(['publicJobs', 'sm']);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isPasswordTouched, setIsPasswordTouched] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);

  function validatePassword(val: string): string | null {
    if (!val) return null;
    const key = checkPasswordComplexity(val);
    return key ? t(key) : null;
  }

  function validateConfirm(val: string, pw: string): string | null {
    if (val && val !== pw) return t("publicJobs:application.validation.passwordMismatch");
    return null;
  }

  // A submit-time error sits under the field it belongs to, where the parent
  // scrolls and focuses: a single line under both fields was ~1500px below
  // the fold with nothing pointing at it, so the submit looked dead.
  const shownPasswordError =
    error?.field === "claim_password" ? error.message : passwordError;
  const shownConfirmError =
    error?.field === "claim_password_confirm" ? error.message : confirmError;

  return (
    <div className="sm:col-span-2 mt-3 rounded-xl border border-white/10 bg-card p-4">
      <label className="flex cursor-pointer items-start gap-2.5">
        <input
          type="checkbox"
          checked={isEnabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 cursor-pointer accent-copper"
        />
        <span className="text-sm text-white/80">
          {t("publicJobs:application.claim.toggle")}
        </span>
      </label>
      <p className="mt-1 ms-7 text-xs text-white/50">
        {t("publicJobs:application.claim.description")}
      </p>

      {isEnabled && (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div data-field="claim_password">
            <label
              htmlFor="claim_password"
              className="block text-xs text-white/55"
            >
              {t("publicJobs:application.claim.passwordLabel")}
            </label>
            <input
              id="claim_password"
              name="claim_password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                onPasswordChange(e.target.value);
                if (isPasswordTouched) setPasswordError(validatePassword(e.target.value));
                if (confirmError && passwordConfirm) setConfirmError(validateConfirm(passwordConfirm, e.target.value));
              }}
              onBlur={(e) => {
                setIsPasswordTouched(true);
                setPasswordError(validatePassword(e.target.value));
              }}
              aria-invalid={!!shownPasswordError}
              aria-describedby={
                shownPasswordError ? "claim_password-error" : "claim_password-hint"
              }
              className={`mt-1 ${INPUT_CLS}`}
            />
            {shownPasswordError ? (
              <p id="claim_password-error" className="mt-1 text-xs text-danger">
                {shownPasswordError}
              </p>
            ) : (
              <p id="claim_password-hint" className="mt-1 text-xs text-white/35">
                {t("publicJobs:application.claim.passwordHint")}
              </p>
            )}
          </div>
          <div data-field="claim_password_confirm">
            <label
              htmlFor="claim_password_confirm"
              className="block text-xs text-white/55"
            >
              {t("publicJobs:application.claim.passwordConfirmLabel")}
            </label>
            <input
              id="claim_password_confirm"
              name="claim_password_confirm"
              type="password"
              autoComplete="new-password"
              value={passwordConfirm}
              onChange={(e) => {
                onPasswordConfirmChange(e.target.value);
                if (confirmError) setConfirmError(null);
              }}
              onBlur={(e) => setConfirmError(validateConfirm(e.target.value, password))}
              aria-invalid={!!shownConfirmError}
              aria-describedby={
                shownConfirmError ? "claim_password_confirm-error" : undefined
              }
              className={`mt-1 ${INPUT_CLS}`}
            />
            {shownConfirmError && (
              <p id="claim_password_confirm-error" className="mt-1 text-xs text-danger">
                {shownConfirmError}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
