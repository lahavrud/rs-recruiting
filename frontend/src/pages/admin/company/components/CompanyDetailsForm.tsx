import { useRef, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { CompanyProfileAdminUpdate, CompanyProfileRead } from "@/types/auth";
import { focusFirstError } from "@/utils/focusFirstError";
import { validateCompanyProfile } from "@/utils/validators";

import {
  DETAIL_FIELDS,
  detailsOf,
  detailsUpdate,
  saveFieldErrors,
  type CompanyDetails,
} from "../companyPageUtils";

interface Spec {
  key: keyof CompanyDetails;
  label: string;
  /** Typed left to right (numbers, an address of letters and digits stays in the reading direction). */
  ltr?: boolean;
  type?: "email" | "tel";
  inputMode?: "numeric";
  autoComplete?: string;
  full?: boolean;
  optional?: boolean;
  maxLength?: number;
}

const COMPANY_ID_LENGTH = 9;
// The backend schema's limits (CompanyProfileAdminUpdate), so the input stops where the server would refuse.
const NAME_MAX = 100;
const ADDRESS_MAX = 200;
const EMAIL_MAX = 255;
const LANDLINE_MAX = 20;

/**
 * The company's business details, edited where they are read: the fields hold the saved values,
 * "save" turns on once something changed and sends only that. A refused field says why under it
 * and takes focus, as everywhere else in the admin's forms.
 */
export default function CompanyDetailsForm({
  profile,
  hasAccount,
  onSave,
}: {
  profile: CompanyProfileRead;
  /** The contact email is also the company's sign-in: say so under it. */
  hasAccount: boolean;
  onSave: (update: CompanyProfileAdminUpdate) => Promise<CompanyProfileRead>;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const [saved, setSaved] = useState(() => detailsOf(profile));
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSaving, setIsSaving] = useState(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const update = detailsUpdate(saved, form);
  const isDirty = Object.keys(update).length > 0;

  const company: Spec[] = [
    {
      key: "name",
      label: t("admin:companies.fields.name"),
      full: true,
      autoComplete: "organization",
      maxLength: NAME_MAX,
    },
    {
      key: "company_id",
      label: t("admin:companies.fields.companyId"),
      ltr: true,
      inputMode: "numeric",
      maxLength: COMPANY_ID_LENGTH,
    },
    {
      key: "address",
      label: t("admin:companies.fields.address"),
      autoComplete: "street-address",
      maxLength: ADDRESS_MAX,
    },
  ];
  const contact: Spec[] = [
    {
      key: "contact_first_name",
      label: t("admin:companies.fields.contactFirstName"),
      maxLength: NAME_MAX,
    },
    {
      key: "contact_last_name",
      label: t("admin:companies.fields.contactLastName"),
      maxLength: NAME_MAX,
    },
    {
      key: "contact_email",
      label: t("admin:companies.fields.contactEmail"),
      ltr: true,
      type: "email",
      full: true,
      maxLength: EMAIL_MAX,
    },
    {
      key: "contact_mobile_phone",
      label: t("admin:companies.fields.contactMobile"),
      ltr: true,
      type: "tel",
    },
    {
      key: "contact_landline_phone",
      label: t("admin:companies.fields.contactLandline"),
      ltr: true,
      type: "tel",
      optional: true,
      maxLength: LANDLINE_MAX,
    },
  ];

  function set(key: keyof CompanyDetails, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key])
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSaving || !isDirty) return;
    const invalid = validateCompanyProfile(form, t);
    setErrors(invalid);
    if (Object.keys(invalid).length > 0) {
      focusFirstError(invalid, DETAIL_FIELDS);
      return;
    }
    setIsSaving(true);
    try {
      const next = detailsOf(await onSave(update));
      // The form turns clean, so Save disables itself: a focused disabled button drops focus on
      // <body>. Hand focus to the section's heading first.
      const active = document.activeElement;
      if (active === saveRef.current || active === document.body)
        headingRef.current?.focus({ preventScroll: true });
      setSaved(next);
      setForm(next);
      toast.success(t("admin:companyPage.details.saved"));
    } catch (err) {
      const fieldErrors = saveFieldErrors(t, err);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length > 0)
        focusFirstError(fieldErrors, DETAIL_FIELDS);
      else toast.error(t("admin:companyPage.details.saveError"));
    } finally {
      setIsSaving(false);
    }
  }

  const field = (s: Spec) => {
    const id = `company-${s.key}`;
    const error = errors[s.key];
    const hint =
      s.key === "contact_email" && hasAccount
        ? t("admin:companyPage.details.emailHint")
        : undefined;
    return (
      <Field
        key={s.key}
        id={id}
        name={s.key}
        label={s.label}
        full={s.full}
        optional={s.optional}
        error={error}
        hint={hint}
      >
        <input
          id={id}
          type={s.type ?? "text"}
          dir={s.ltr ? "ltr" : undefined}
          inputMode={s.inputMode}
          autoComplete={s.autoComplete ?? "off"}
          maxLength={s.maxLength}
          value={form[s.key]}
          aria-invalid={error ? true : undefined}
          onChange={(e) => set(s.key, e.target.value)}
          className={`${s.ltr ? "text-end " : ""}${ADMIN_INPUT_CLS}`}
        />
      </Field>
    );
  };

  return (
    <section
      aria-labelledby="company-details"
      className="border-t border-line pt-8 pb-12"
    >
      <h2
        id="company-details"
        ref={headingRef}
        tabIndex={-1}
        className="text-body font-bold text-fg outline-none"
      >
        {t("admin:companyPage.details.title")}
      </h2>
      <form noValidate onSubmit={handleSubmit} className="mt-6 max-w-[46rem] space-y-8">
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-small text-fg-muted">
            {t("admin:companies.formSections.company")}
          </legend>
          {company.map(field)}
        </fieldset>
        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-small text-fg-muted">
            {t("admin:companies.formSections.contact")}
          </legend>
          {contact.map(field)}
        </fieldset>
        <div className="flex justify-end">
          <Button
            ref={saveRef}
            type="submit"
            size="control-sm"
            pending={isSaving}
            disabled={!isDirty}
          >
            {t("admin:companyPage.details.save")}
          </Button>
        </div>
      </form>
    </section>
  );
}
