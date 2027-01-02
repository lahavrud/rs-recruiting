import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";

import Button from "@/components/ui/Button";
import Eyebrow from "@/components/ui/Eyebrow";
import Field from "@/components/ui/Field";
import { fieldErrorId, fieldErrorProps } from "@/components/ui/fieldA11y";
import FieldError from "@/components/ui/FieldError";
import Logo from "@/components/ui/Logo";
import { useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { registerCandidate } from "@/services/auth";
import { errorAlertCls, INPUT_CLS } from "@/styles/forms";
import { apiErrorKey, validationErrorFields } from "@/utils/apiError";
import { clearAuthPrefillEmail, peekAuthPrefillEmail } from "@/utils/authPrefill";
import { focusFirstError } from "@/utils/focusFirstError";
import { isPasswordTooLong } from "@/utils/passwordComplexity";
import { EMAIL_RE } from "@/utils/validators";

import AuthShell from "./components/AuthShell";

type FieldName =
  | "fullName"
  | "email"
  | "password"
  | "passwordConfirm"
  | "privacy"
  | "terms";

type FieldErrors = Partial<Record<FieldName, string>>;

// Visual order, for focusing the first invalid field on a refused submit.
const FIELD_ORDER: readonly FieldName[] = [
  "fullName",
  "email",
  "password",
  "passwordConfirm",
  "terms",
  "privacy",
];

// A server 422 names the request's fields; each maps to the form field and
// the message its client rule would have shown.
const SERVER_FIELDS: Record<string, [FieldName, string]> = {
  full_name: ["fullName", "auth:registerCandidate.validation.fullNameMin"],
  email: ["email", "auth:register.validation.emailInvalid"],
  password: ["password", "auth:registerCandidate.validation.passwordComplexity"],
};

const PASSWORD_RE = {
  upper: /[A-Z]/,
  lower: /[a-z]/,
  digit: /\d/,
  special: /[^A-Za-z0-9]/,
};
/**
 * Candidate self-registration form. Mirrors the company `RegisterPage`
 * shape: per-field inline errors validated on blur (cleared on next
 * keystroke), and TOS / privacy as modal-on-click summaries with a
 * checkbox to accept. The candidate flow is single-step (no signature,
 * no logo, no company details) so the layout stays tight.
 */
export default function RegisterCandidatePage() {
  const { t } = useTranslation(['auth', 'common', 'http', 'legal']);
  const { isAuthenticated } = useAuth();
  // The already-applied screen hands over the address on the application, in
  // memory (utils/authPrefill, never the URL): an account opened with it is
  // linked to the application at activation. Read once: a later visit starts empty.
  const [form, setForm] = useState(() => ({
    fullName: "",
    email: peekAuthPrefillEmail(),
    password: "",
    passwordConfirm: "",
  }));
  useEffect(clearAuthPrefillEmail, []);
  const [isPrivacyAccepted, setIsPrivacyAccepted] = useState(false);
  const [isTermsAccepted, setIsTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);

  // Lock background scroll while a policy modal is open — matches the
  // company register's behavior so the page doesn't twitch on close.
  useEffect(() => {
    if (isTermsOpen || isPrivacyOpen) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isTermsOpen, isPrivacyOpen]);

  usePageTitle(t(isSubmitted ? "auth:registerCandidate.success.title" : "auth:registerCandidate.subtitle"));

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  function validateField(name: FieldName, value: string): string {
    if (name === "fullName") {
      if (!value.trim())
        return t("auth:registerCandidate.validation.fullNameRequired");
      if (value.trim().length < 2)
        return t("auth:registerCandidate.validation.fullNameMin");
    }
    if (name === "email") {
      if (!value.trim())
        return t("auth:register.validation.emailRequired");
      if (!EMAIL_RE.test(value))
        return t("auth:register.validation.emailInvalid");
    }
    if (name === "password") {
      if (!value)
        return t("auth:register.validation.passwordRequired");
      if (value.length < 8)
        return t("auth:register.validation.passwordMin");
      if (isPasswordTooLong(value))
        return t("auth:register.validation.passwordTooLong");
      if (
        !PASSWORD_RE.upper.test(value) ||
        !PASSWORD_RE.lower.test(value) ||
        !PASSWORD_RE.digit.test(value) ||
        !PASSWORD_RE.special.test(value)
      )
        return t("auth:registerCandidate.validation.passwordComplexity");
    }
    if (name === "passwordConfirm") {
      if (!value)
        return t("auth:register.validation.confirmRequired");
      if (value !== form.password)
        return t("auth:register.validation.confirmMismatch");
    }
    return "";
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
    if (fieldErrors[name as FieldName]) {
      setFieldErrors((prev) => ({ ...prev, [name]: "" }));
    }
  }

  function handleBlur(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    const msg = validateField(name as FieldName, value);
    setFieldErrors((prev) => ({ ...prev, [name]: msg }));
  }

  function validateAll(): boolean {
    const errs: FieldErrors = {
      fullName: validateField("fullName", form.fullName),
      email: validateField("email", form.email),
      password: validateField("password", form.password),
      passwordConfirm: validateField("passwordConfirm", form.passwordConfirm),
      privacy: isPrivacyAccepted
        ? ""
        : t("auth:register.validation.privacyRequired"),
      terms: isTermsAccepted
        ? ""
        : t("auth:register.validation.termsRequired"),
    };
    setFieldErrors(errs);
    focusFirstError(errs, FIELD_ORDER);
    return Object.values(errs).every((v) => !v);
  }

  /** Puts a refusal the server pins on fields under them; false if it doesn't. */
  function showServerFieldErrors(err: unknown): boolean {
    const errs: FieldErrors = {};
    if (axios.isAxiosError(err) && err.response?.status === 409) {
      errs.email = t("auth:registerCandidate.errors.emailExists");
    }
    for (const field of validationErrorFields(err)) {
      const mapped = SERVER_FIELDS[field];
      if (mapped) errs[mapped[0]] = t(mapped[1]);
    }
    if (Object.keys(errs).length === 0) return false;
    setFieldErrors((prev) => ({ ...prev, ...errs }));
    focusFirstError(errs, FIELD_ORDER);
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!validateAll()) return;
    setIsSubmitting(true);
    try {
      await registerCandidate({
        email: form.email.trim().toLowerCase(),
        password: form.password,
        full_name: form.fullName.trim(),
        privacy_accepted: isPrivacyAccepted,
        terms_accepted: isTermsAccepted,
      });
      setIsSubmitted(true);
    } catch (err) {
      if (showServerFieldErrors(err)) return;
      setFormError(
        t(
          apiErrorKey(err, {
            409: "auth:registerCandidate.errors.emailExists",
            429: "auth:registerCandidate.errors.tooManyAttempts",
            422: "auth:registerCandidate.errors.validation",
          }),
        ),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSubmitted) {
    return (
      <AuthShell>
        <div className="w-full max-w-md space-y-6 rounded-xl border border-white/10 border-t-copper/50 bg-card p-8 text-center">
          <div className="flex justify-center">
            <Logo size={36} />
          </div>
          <h1 className="text-lg font-semibold text-white/85">
            {t("auth:registerCandidate.success.title")}
          </h1>
          <p className="text-sm text-white/60">
            {t("auth:registerCandidate.success.body")}
          </p>
          <Link
            to="/login"
            className="inline-block rounded-sm border border-white/20 px-4 py-2 text-sm text-white/70 transition hover:border-white/40 hover:text-white"
          >
            {t("auth:register.success.backToLogin")}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="w-full max-w-md space-y-8 rounded-xl border border-white/10 border-t-copper/50 bg-card">
        <div className="px-6 pt-8 text-center sm:px-8">
          <div className="flex justify-center">
            <Logo size={36} />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-white/85">
            {t("auth:registerCandidate.subtitle")}
          </h1>
          <p className="mt-1 text-xs text-white/50">
            {t("auth:registerCandidate.description")}
          </p>
        </div>

        <form
          className="space-y-5 px-6 sm:px-8"
          onSubmit={handleSubmit}
          noValidate
        >
          {formError && (
            <div role="alert" className={errorAlertCls}>
              {formError}
            </div>
          )}

          <Field
            label={t("auth:registerCandidate.fullNameLabel")}
            error={fieldErrors.fullName}
          >
            <input
              id="fullName"
              name="fullName"
              type="text"
              required
              autoComplete="name"
              value={form.fullName}
              onChange={handleChange}
              onBlur={handleBlur}
              className={INPUT_CLS}
              placeholder={t("auth:registerCandidate.fullNamePlaceholder")}
            />
          </Field>

          <Field
            label={t("auth:register.emailLabel")}
            error={fieldErrors.email}
          >
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={form.email}
              onChange={handleChange}
              onBlur={handleBlur}
              dir="ltr"
              className={INPUT_CLS}
              placeholder={t("auth:registerCandidate.emailPlaceholder")}
            />
          </Field>

          <Field
            label={t("auth:register.passwordLabel")}
            error={fieldErrors.password}
          >
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="new-password"
              value={form.password}
              onChange={handleChange}
              onBlur={handleBlur}
              className={INPUT_CLS}
              placeholder={t("auth:register.passwordPlaceholder")}
            />
          </Field>

          <Field
            label={t("auth:register.confirmLabel")}
            error={fieldErrors.passwordConfirm}
          >
            <input
              id="passwordConfirm"
              name="passwordConfirm"
              type="password"
              required
              autoComplete="new-password"
              value={form.passwordConfirm}
              onChange={handleChange}
              onBlur={handleBlur}
              className={INPUT_CLS}
              placeholder={t("auth:register.confirmPlaceholder")}
            />
          </Field>

          {/* ───────── Agreement section ───────── */}
          <div>
            <Eyebrow className="mb-2">
              {t("auth:register.agreementSection")}
            </Eyebrow>
            <AgreementCard
              name="terms"
              title={t("auth:register.agreementSectionSiteTerms")}
              readFullLabel={t("auth:register.agreementReadFull")}
              onOpen={() => setIsTermsOpen(true)}
              checkboxLabel={t("auth:register.termsCheckboxLabel")}
              isChecked={isTermsAccepted}
              onChange={(v) => {
                setIsTermsAccepted(v);
                if (v) setFieldErrors((p) => ({ ...p, terms: "" }));
              }}
              error={fieldErrors.terms}
            />
            <div className="mt-2">
              <AgreementCard
                name="privacy"
                title={t("auth:register.agreementSectionPrivacy")}
                readFullLabel={t("auth:register.agreementReadFull")}
                onOpen={() => setIsPrivacyOpen(true)}
                checkboxLabel={t("auth:register.privacyCheckboxLabel")}
                isChecked={isPrivacyAccepted}
                onChange={(v) => {
                  setIsPrivacyAccepted(v);
                  if (v) setFieldErrors((p) => ({ ...p, privacy: "" }));
                }}
                error={fieldErrors.privacy}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-sm bg-action px-4 py-2.5 text-sm font-medium text-on-action transition hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSubmitting
              ? t("auth:register.submittingText")
              : t("auth:register.submitText")}
          </button>
        </form>

        <p className="px-6 pb-8 text-center text-sm text-white/50 sm:px-8">
          <Link to="/login" className="text-copper transition hover:text-gold">
            {t("auth:registerCandidate.backToLoginLink")}
          </Link>
        </p>
      </div>

      {/* Policy modals — body text lives in the `legal` namespace, shared
          with the standalone policy pages, so it stays in one place. */}
      {isTermsOpen && (
        <PolicyModal
          title={t("auth:register.agreementSectionSiteTerms")}
          body={t("legal:terms.body")}
          acceptLabel={t("common:confirm")}
          closeLabel={t("common:close")}
          isChecked={isTermsAccepted}
          onAccept={() => {
            setIsTermsAccepted(true);
            setFieldErrors((p) => ({ ...p, terms: "" }));
            setIsTermsOpen(false);
          }}
          onClose={() => setIsTermsOpen(false)}
        />
      )}
      {isPrivacyOpen && (
        <PolicyModal
          title={t("auth:register.agreementSectionPrivacy")}
          body={t("legal:privacy.body")}
          acceptLabel={t("common:confirm")}
          closeLabel={t("common:close")}
          isChecked={isPrivacyAccepted}
          onAccept={() => {
            setIsPrivacyAccepted(true);
            setFieldErrors((p) => ({ ...p, privacy: "" }));
            setIsPrivacyOpen(false);
          }}
          onClose={() => setIsPrivacyOpen(false)}
        />
      )}
    </AuthShell>
  );
}

/** Agreement card with eyebrow title, "read full" link, and a checkbox. */
function AgreementCard({
  name,
  title,
  readFullLabel,
  onOpen,
  checkboxLabel,
  isChecked,
  onChange,
  error,
}: {
  /** `data-field` key and id prefix, for focusFirstError and the error link. */
  name: FieldName;
  title: string;
  readFullLabel: string;
  onOpen: () => void;
  checkboxLabel: string;
  isChecked: boolean;
  onChange: (v: boolean) => void;
  error?: string;
}) {
  return (
    <div data-field={name} className="rounded-lg border border-white/6 bg-card-raised px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-white/65">{title}</p>
        <button
          type="button"
          onClick={onOpen}
          className="shrink-0 text-[11px] text-copper-light transition hover:text-gold"
        >
          {readFullLabel}
        </button>
      </div>
      <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-sm text-white/65">
        <input
          type="checkbox"
          checked={isChecked}
          onChange={(e) => onChange(e.target.checked)}
          className="accent-copper"
          {...fieldErrorProps(name, error)}
        />
        <span>{checkboxLabel}</span>
      </label>
      <FieldError id={fieldErrorId(name)} error={error} className="mt-1 text-xs text-danger" />
    </div>
  );
}

/** Scrollable modal with the full policy text + accept/close buttons. */
function PolicyModal({
  title,
  body,
  acceptLabel,
  closeLabel,
  isChecked,
  onAccept,
  onClose,
}: {
  title: string;
  body: string;
  acceptLabel: string;
  closeLabel: string;
  isChecked: boolean;
  onAccept: () => void;
  onClose: () => void;
}) {
  const paragraphs = body.split("\n\n");
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-white/10 bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3">
          <h2 className="text-sm font-semibold text-white/85">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="flex size-8 items-center justify-center text-white/50 transition hover:text-white"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              className="size-4"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18 18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-sm leading-relaxed text-white/75">
          {paragraphs.map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-white/8 px-5 py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            {closeLabel}
          </Button>
          <button
            type="button"
            onClick={onAccept}
            className="rounded-sm bg-action px-4 py-1.5 text-sm font-medium text-on-action transition hover:bg-action-hover"
          >
            {isChecked ? closeLabel : acceptLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
