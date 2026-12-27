import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import Logo from "@/components/ui/Logo";
import { type SignatureCanvasRef } from "@/components/ui/SignatureCanvas";
import { useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { getInviteMetadata, register } from "@/services/auth";
import { errorAlertCls } from "@/styles/forms";
import { apiErrorKey, validationErrorFields } from "@/utils/apiError";
import { focusFirstError } from "@/utils/focusFirstError";
import { isPasswordTooLong } from "@/utils/passwordComplexity";
import { COMPANY_ID_RE, EMAIL_RE, MOBILE_RE } from "@/utils/validators";

import AuthShell from "./components/AuthShell";
import RegisterModals from "./components/RegisterModals";
import RegisterStep1Form from "./components/RegisterStep1Form";
import RegisterStep2Form from "./components/RegisterStep2Form";
import { REGISTER_STEP_HEADING_ID } from "./components/registerStepUtils";

// Visual order of each step, for focusing the first invalid field.
const STEP_1_ORDER = [
  "companyName",
  "companyId",
  "address",
  "logo",
  "contactFirstName",
  "contactLastName",
  "contactMobilePhone",
  "email",
  "password",
  "confirm",
] as const;
const STEP_2_ORDER = ["terms", "privacy", "signature"] as const;

// A server 422 names the request's fields (multipart names); each maps to the
// step-1 field and the message its client rule would have shown.
const SERVER_FIELDS: Record<string, [(typeof STEP_1_ORDER)[number], string]> = {
  company_name: ["companyName", "auth:register.validation.companyNameMax"],
  company_id: ["companyId", "auth:register.validation.companyIdInvalid"],
  address: ["address", "auth:register.validation.addressMax"],
  contact_mobile_phone: ["contactMobilePhone", "auth:register.validation.mobilePhoneInvalid"],
  email: ["email", "auth:register.validation.emailInvalid"],
  password: ["password", "auth:register.validation.passwordComplexity"],
};

function useValidation() {
  const { t } = useTranslation(['auth', 'common']);
  return {
    validateEmail(v: string): string {
      if (!v.trim()) return t("auth:register.validation.emailRequired");
      if (!EMAIL_RE.test(v))
        return t("auth:register.validation.emailInvalid");
      return "";
    },
    validatePassword(v: string): string {
      if (!v) return t("auth:register.validation.passwordRequired");
      if (v.length < 8) return t("auth:register.validation.passwordMin");
      if (isPasswordTooLong(v)) return t("auth:register.validation.passwordTooLong");
      if (!/[A-Z]/.test(v)) return t("auth:register.validation.passwordUppercase");
      if (!/[a-z]/.test(v)) return t("auth:register.validation.passwordLowercase");
      if (!/\d/.test(v)) return t("auth:register.validation.passwordDigit");
      if (!/[^A-Za-z0-9]/.test(v)) return t("auth:register.validation.passwordSpecial");
      return "";
    },
    validateConfirm(v: string, pw: string): string {
      if (!v) return t("auth:register.validation.confirmRequired");
      if (v !== pw) return t("auth:register.validation.confirmMismatch");
      return "";
    },
    validateCompanyName(v: string): string {
      if (!v.trim()) return t("auth:register.validation.companyNameRequired");
      if (v.length > 100) return t("auth:register.validation.companyNameMax");
      return "";
    },
    validateCompanyId(v: string): string {
      if (!v.trim()) return t("auth:register.validation.companyIdRequired");
      if (!COMPANY_ID_RE.test(v)) return t("auth:register.validation.companyIdInvalid");
      return "";
    },
    validateContactFirstName(v: string): string {
      if (!v.trim()) return t("auth:register.validation.contactFirstNameRequired");
      return "";
    },
    validateContactLastName(v: string): string {
      if (!v.trim()) return t("auth:register.validation.contactLastNameRequired");
      return "";
    },
    validateMobilePhone(v: string): string {
      if (!v.trim()) return t("auth:register.validation.mobilePhoneRequired");
      if (!MOBILE_RE.test(v.replace(/[-\s]/g, "")))
        return t("auth:register.validation.mobilePhoneInvalid");
      return "";
    },
    validateLogo(f: File | null): string {
      if (!f) return t("auth:register.validation.logoRequired");
      return "";
    },
    validateSignature(isEmpty: boolean): string {
      if (isEmpty) return t("auth:register.validation.signatureRequired");
      return "";
    },
    validateAddress(v: string): string {
      if (!v.trim()) return t("auth:register.validation.addressRequired");
      if (v.length > 200) return t("auth:register.validation.addressMax");
      return "";
    },
    validatePrivacy(accepted: boolean): string {
      if (!accepted) return t("auth:register.validation.privacyRequired");
      return "";
    },
    validateTerms(accepted: boolean): string {
      if (!accepted) return t("auth:register.validation.termsRequired");
      return "";
    },
  };
}

interface FormState {
  email: string;
  password: string;
  confirm: string;
  companyName: string;
  companyId: string;
  address: string;
  contactFirstName: string;
  contactLastName: string;
  contactMobilePhone: string;
  contactLandlinePhone: string;
}

const EMPTY: FormState = {
  email: "",
  password: "",
  confirm: "",
  companyName: "",
  companyId: "",
  address: "",
  contactFirstName: "",
  contactLastName: "",
  contactMobilePhone: "",
  contactLandlinePhone: "",
};

/** The tab title follows the page's heading: no invite, done, or the form. */
function registerTitleKey(isNoToken: boolean, isSuccess: boolean): string {
  if (isNoToken) return "auth:register.noToken.title";
  return isSuccess ? "auth:register.success.title" : "auth:register.title";
}

export default function RegisterPage() {
  const { t } = useTranslation(['auth', 'common']);
  const val = useValidation();
  const { isAuthenticated } = useAuth();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get("token");

  const [step, setStep] = useState<1 | 2>(1);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [isPrivacyAccepted, setIsPrivacyAccepted] = useState(false);
  const [isTermsAccepted, setIsTermsAccepted] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<
    Partial<FormState & { logo: string; signature: string; privacy: string; terms: string }>
  >({});
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isContractOpen, setIsContractOpen] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  const [isPrivacyOpen, setIsPrivacyOpen] = useState(false);
  const [isMetadataLoading, setIsMetadataLoading] = useState(() => !!inviteToken);
  const [isTokenInvalid, setIsTokenInvalid] = useState(false);
  const [isEmailPreFilled, setIsEmailPreFilled] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const sigCanvasRef = useRef<SignatureCanvasRef>(null);

  // "Next" and "back" unmount the button that was pressed, which dropped focus
  // to <body>. Move it to the new step's first heading instead, so a screen
  // reader says where the user landed and Tab continues from there.
  const isHeadingFocusPending = useRef(false);
  useEffect(() => {
    if (!isHeadingFocusPending.current) return;
    isHeadingFocusPending.current = false;
    document.getElementById(REGISTER_STEP_HEADING_ID)?.focus({ preventScroll: true });
  }, [step]);

  function goToStep(target: 1 | 2) {
    isHeadingFocusPending.current = true;
    setStep(target);
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    if (!inviteToken) return;
    getInviteMetadata(inviteToken)
      .then((meta) => {
        setForm((prev) => ({ ...prev, email: meta.email ?? prev.email }));
        if (meta.email) setIsEmailPreFilled(true);
      })
      .catch(() => setIsTokenInvalid(true))
      .finally(() => setIsMetadataLoading(false));
  }, [inviteToken]);

  useEffect(() => {
    if (isContractOpen || isTermsOpen || isPrivacyOpen)
      document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isContractOpen, isTermsOpen, isPrivacyOpen]);

  usePageTitle(t(registerTitleKey(!inviteToken || isTokenInvalid, isSuccess)));

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

  if (!inviteToken || isTokenInvalid) {
    return (
      <AuthShell className="px-4">
        <div className="w-full max-w-md rounded-xl border border-white/10 bg-card p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-warning/30 bg-warning/10 text-lg text-warning">
            ✕
          </div>
          <h1 className="mt-5 text-lg font-semibold text-white/90">
            {t("auth:register.noToken.title")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/50">
            {t("auth:register.noToken.message")}
          </p>
          <Link
            to="/login"
            className="mt-7 inline-block rounded-sm border border-white/20 px-6 py-2.5 text-sm text-white/60 transition hover:border-white/40 hover:text-white/90"
          >
            {t("auth:register.noToken.backToLogin")}
          </Link>
        </div>
      </AuthShell>
    );
  }

  if (isMetadataLoading) {
    return (
      <AuthShell className="">
        <p className="text-sm text-white/50">{t("common:loading")}</p>
      </AuthShell>
    );
  }

  function set(field: keyof FormState, value: string) {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (fieldErrors[field]) setFieldErrors((prev) => ({ ...prev, [field]: "" }));
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    set(e.target.name as keyof FormState, e.target.value);
  }

  function handleBlur(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    let err = "";
    switch (name as keyof FormState) {
      case "email": err = val.validateEmail(value); break;
      case "password": err = val.validatePassword(value); break;
      case "confirm": err = val.validateConfirm(value, form.password); break;
      case "companyName": err = val.validateCompanyName(value); break;
      case "companyId": err = val.validateCompanyId(value); break;
      case "address": err = val.validateAddress(value); break;
      case "contactFirstName": err = val.validateContactFirstName(value); break;
      case "contactLastName": err = val.validateContactLastName(value); break;
      case "contactMobilePhone": err = val.validateMobilePhone(value); break;
    }
    setFieldErrors((prev) => ({ ...prev, [name]: err }));
  }

  function handleLogoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    setLogoFile(file);
    if (file) setFieldErrors((prev) => ({ ...prev, logo: "" }));
  }

  function validateStep1(): boolean {
    const errors: Partial<FormState & { logo: string }> = {
      companyName: val.validateCompanyName(form.companyName),
      companyId: val.validateCompanyId(form.companyId),
      address: val.validateAddress(form.address),
      contactFirstName: val.validateContactFirstName(form.contactFirstName),
      contactLastName: val.validateContactLastName(form.contactLastName),
      contactMobilePhone: val.validateMobilePhone(form.contactMobilePhone),
      email: val.validateEmail(form.email),
      password: val.validatePassword(form.password),
      confirm: val.validateConfirm(form.confirm, form.password),
      logo: val.validateLogo(logoFile),
    };
    setFieldErrors(errors);
    focusFirstError(errors, STEP_1_ORDER);
    return Object.values(errors).every((e) => !e);
  }

  function validateStep2(): boolean {
    const errors = {
      signature: val.validateSignature(sigCanvasRef.current?.isEmpty() ?? true),
      terms: val.validateTerms(isTermsAccepted),
      privacy: val.validatePrivacy(isPrivacyAccepted),
    };
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    focusFirstError(errors, STEP_2_ORDER);
    return Object.values(errors).every((e) => !e);
  }

  function handleNext() {
    if (validateStep1()) {
      setSubmitError(null);
      goToStep(2);
    }
  }

  /**
   * A refusal the server pins on a field (the email already registered, a
   * rejected logo, a field its validation refused): back to step 1, the
   * message under the field, focus on it. False when it pins on none.
   */
  function showServerFieldErrors(err: unknown): boolean {
    const errors: Partial<Record<(typeof STEP_1_ORDER)[number], string>> = {};
    const status = axios.isAxiosError(err) ? err.response?.status : undefined;
    const detail: unknown = axios.isAxiosError(err) ? err.response?.data?.detail : undefined;
    if (status === 409) errors.email = t("auth:register.errors.emailExists");
    if (status === 413 || detail === "unsupported_file_type") {
      errors.logo = t("auth:register.validation.logoRejected");
    }
    for (const field of validationErrorFields(err)) {
      const mapped = SERVER_FIELDS[field];
      if (mapped) errors[mapped[0]] = t(mapped[1]);
    }
    if (Object.keys(errors).length === 0) return false;
    setFieldErrors((prev) => ({ ...prev, ...errors }));
    setStep(1);
    focusFirstError(errors, STEP_1_ORDER);
    return true;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!validateStep2()) return;

    const sigCanvas = sigCanvasRef.current;
    if (!sigCanvas) return;
    const dataUrl = sigCanvas.toDataURL();
    const sigBase64 = dataUrl.split(",")[1] ?? "";

    const fd = new FormData();
    fd.append("email", form.email.trim());
    fd.append("password", form.password);
    fd.append("company_name", form.companyName.trim());
    fd.append("company_id", form.companyId.trim());
    fd.append("address", form.address.trim());
    fd.append("contact_first_name", form.contactFirstName.trim());
    fd.append("contact_last_name", form.contactLastName.trim());
    fd.append("contact_mobile_phone", form.contactMobilePhone.trim());
    if (form.contactLandlinePhone.trim())
      fd.append("contact_landline_phone", form.contactLandlinePhone.trim());
    fd.append("agreement_signature", sigBase64);
    fd.append("privacy_accepted", String(isPrivacyAccepted));
    fd.append("terms_accepted", String(isTermsAccepted));
    fd.append("logo", logoFile!);

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await register(fd, inviteToken!);
      setIsSuccess(true);
    } catch (err) {
      if (showServerFieldErrors(err)) return;
      setSubmitError(
        axios.isAxiosError(err)
          ? t(
              apiErrorKey(err, {
                429: "auth:register.errors.tooManyAttempts",
                400: "auth:register.errors.invalidToken",
                422: "auth:register.errors.failed",
              }),
            )
          : t("auth:register.errors.unexpected"),
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isSuccess) {
    return (
      <AuthShell>
        <div className="w-full max-w-md rounded-xl border border-success/20 bg-success/8 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-success/30 bg-success/10 text-lg text-success">
            ✓
          </div>
          <h1 className="mt-5 text-lg font-semibold text-white/90">
            {t("auth:register.success.title")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/50">
            {t("auth:register.success.message")}
          </p>
          <Link
            to="/login"
            className="mt-7 inline-block rounded-sm border border-white/20 px-6 py-2.5 text-sm text-white/60 transition hover:border-white/40 hover:text-white/90"
          >
            {t("auth:register.success.backToLogin")}
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <div className="min-h-screen bg-void px-4 py-10">
      <div className="mx-auto max-w-xl">
        {/* Header */}
        <div className="mb-6 flex items-center gap-3">
          <Logo size={28} />
          <div>
            <h1 className="text-lg font-semibold text-white/85">{t("auth:register.title")}</h1>
            <p className="text-xs text-white/50">{t("auth:register.subtitle")}</p>
          </div>
        </div>

        {/* Step indicator */}
        <div className="mb-6 flex items-center gap-2">
          <div
            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${step === 1 ? "bg-action text-on-action" : "bg-copper/20 text-copper-light"}`}
          >
            {step === 2 ? "✓" : "1"}
          </div>
          <div className="h-px flex-1 bg-white/10" />
          <div
            className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${step === 2 ? "bg-action text-on-action" : "bg-white/8 text-white/50"}`}
          >
            2
          </div>
        </div>

        {submitError && (
          <div role="alert" className={`mb-5 ${errorAlertCls}`}>
            {submitError}
          </div>
        )}

        {step === 1 && (
          <RegisterStep1Form
            form={form}
            fieldErrors={fieldErrors}
            isEmailPreFilled={isEmailPreFilled}
            logoInputRef={logoInputRef}
            onFieldChange={handleChange}
            onFieldBlur={handleBlur}
            onLogoChange={handleLogoChange}
            onNext={handleNext}
          />
        )}

        {step === 2 && (
          <RegisterStep2Form
            isTermsAccepted={isTermsAccepted}
            isPrivacyAccepted={isPrivacyAccepted}
            fieldErrors={fieldErrors}
            isSubmitting={isSubmitting}
            sigCanvasRef={sigCanvasRef}
            onTermsChange={(accepted) => {
              setIsTermsAccepted(accepted);
              if (accepted) setFieldErrors((prev) => ({ ...prev, terms: "" }));
            }}
            onPrivacyChange={(accepted) => {
              setIsPrivacyAccepted(accepted);
              if (accepted) setFieldErrors((prev) => ({ ...prev, privacy: "" }));
            }}
            onSignatureBegin={() => setFieldErrors((prev) => ({ ...prev, signature: "" }))}
            onOpenContract={() => setIsContractOpen(true)}
            onOpenTerms={() => setIsTermsOpen(true)}
            onOpenPrivacy={() => setIsPrivacyOpen(true)}
            onBack={() => { goToStep(1); setSubmitError(null); }}
            onSubmit={handleSubmit}
          />
        )}

        <p className="mt-6 text-center text-xs text-white/50">
          {t("auth:register.haveAccount")}{" "}
          <Link to="/login" className="text-copper transition hover:text-gold">
            {t("auth:register.loginLink")}
          </Link>
        </p>
      </div>

      <RegisterModals
        isContractOpen={isContractOpen}
        isTermsOpen={isTermsOpen}
        isPrivacyOpen={isPrivacyOpen}
        onCloseContract={() => setIsContractOpen(false)}
        onCloseTerms={() => setIsTermsOpen(false)}
        onClosePrivacy={() => setIsPrivacyOpen(false)}
        onAcceptTerms={() => {
          setIsTermsAccepted(true);
          setFieldErrors((prev) => ({ ...prev, terms: "" }));
          setIsTermsOpen(false);
        }}
        onAcceptPrivacy={() => {
          setIsPrivacyAccepted(true);
          setFieldErrors((prev) => ({ ...prev, privacy: "" }));
          setIsPrivacyOpen(false);
        }}
      />
    </div>
  );
}
