import { useTranslation } from "react-i18next";

import Eyebrow from "@/components/ui/Eyebrow";
import Field from "@/components/ui/Field";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import type { CompanyProfileAdminCreate } from "@/types/auth";

type Key = keyof CompanyProfileAdminCreate;

interface Spec {
  key: Key;
  label: string;
  /** Typed left to right (ח.פ, the email, the phones), so it reads that way in the field. */
  ltr?: boolean;
  type?: "email" | "tel";
  inputMode?: "numeric";
  autoComplete?: string;
  placeholder?: string;
  full?: boolean;
  optional?: boolean;
  maxLength?: number;
}

const COMPANY_ID_LENGTH = 9;
const MOBILE_LENGTH = 10;
// The backend schema's limits (CompanyProfileAdminCreate), so the input stops where the server would refuse.
const NAME_MAX = 100;
const ADDRESS_MAX = 200;
const EMAIL_MAX = 255;
const LANDLINE_MAX = 20;

/**
 * The dialog's actions stay in view under the form (a sticky footer): a field brought into view by
 * focus (Tab, a refused submit) stops above them instead of behind them.
 */
const FOCUS_CLEARS_FOOTER = "scroll-mb-24";

/** The id of a field's control, which `focusFirstError` also finds it by (`data-field` is the key). */
const fieldId = (key: Key) => `new-company-${key}`;

/**
 * A new company's details, in two groups: the company and its contact person. The same fields,
 * labels and control as the company page's details form; every field is required except the
 * landline, which says so.
 */
export default function CompanyProfileFields({
  form,
  setField,
  errors,
}: {
  form: Partial<CompanyProfileAdminCreate>;
  setField: (key: Key, value: string) => void;
  errors: Record<string, string>;
}) {
  const { t } = useTranslation("admin");

  const company: Spec[] = [
    {
      key: "name",
      label: t("admin:companies.fields.name"),
      full: true,
      autoComplete: "organization",
      placeholder: t("admin:companies.placeholders.name"),
      maxLength: NAME_MAX,
    },
    {
      key: "company_id",
      label: t("admin:companies.fields.companyId"),
      ltr: true,
      inputMode: "numeric",
      placeholder: "123456789",
      maxLength: COMPANY_ID_LENGTH,
    },
    {
      key: "address",
      label: t("admin:companies.fields.address"),
      autoComplete: "street-address",
      placeholder: t("admin:companies.placeholders.address"),
      maxLength: ADDRESS_MAX,
    },
  ];
  const contact: Spec[] = [
    {
      key: "contact_email",
      label: t("admin:companies.fields.contactEmail"),
      ltr: true,
      type: "email",
      full: true,
      autoComplete: "email",
      placeholder: "contact@example.com",
      maxLength: EMAIL_MAX,
    },
    {
      key: "contact_first_name",
      label: t("admin:companies.fields.contactFirstName"),
      autoComplete: "given-name",
      maxLength: NAME_MAX,
    },
    {
      key: "contact_last_name",
      label: t("admin:companies.fields.contactLastName"),
      autoComplete: "family-name",
      maxLength: NAME_MAX,
    },
    {
      key: "contact_mobile_phone",
      label: t("admin:companies.fields.contactMobile"),
      ltr: true,
      type: "tel",
      autoComplete: "tel",
      placeholder: "0501234567",
      maxLength: MOBILE_LENGTH,
    },
    {
      key: "contact_landline_phone",
      label: t("admin:companies.fields.contactLandline"),
      ltr: true,
      type: "tel",
      placeholder: "03-1234567",
      optional: true,
      maxLength: LANDLINE_MAX,
    },
  ];

  const field = (s: Spec) => {
    const id = fieldId(s.key);
    return (
      <Field
        key={s.key}
        id={id}
        name={s.key}
        label={s.label}
        full={s.full}
        optional={s.optional}
        error={errors[s.key]}
      >
        <input
          id={id}
          type={s.type ?? "text"}
          dir={s.ltr ? "ltr" : undefined}
          inputMode={s.inputMode}
          autoComplete={s.autoComplete ?? "off"}
          maxLength={s.maxLength}
          placeholder={s.placeholder}
          value={form[s.key] ?? ""}
          onChange={(e) => setField(s.key, e.target.value)}
          className={`${s.ltr ? "text-end " : ""}${FOCUS_CLEARS_FOOTER} ${ADMIN_INPUT_CLS}`}
        />
      </Field>
    );
  };

  return (
    <div className="space-y-8">
      <fieldset
        aria-labelledby="new-company-group-company"
        className="grid gap-4 sm:grid-cols-2"
      >
        <Eyebrow
          id="new-company-group-company"
          color="copper-light"
          className="sm:col-span-2"
        >
          {t("admin:companies.formSections.company")}
        </Eyebrow>
        {company.map(field)}
      </fieldset>
      <fieldset
        aria-labelledby="new-company-group-contact"
        className="grid gap-4 sm:grid-cols-2"
      >
        <Eyebrow
          id="new-company-group-contact"
          color="copper-light"
          className="sm:col-span-2"
        >
          {t("admin:companies.formSections.contact")}
        </Eyebrow>
        {contact.map(field)}
      </fieldset>
    </div>
  );
}
