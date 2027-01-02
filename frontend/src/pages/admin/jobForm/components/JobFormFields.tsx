import { useId, type ReactNode } from "react";

import { useTranslation } from "react-i18next";

import OptionRow from "@/components/admin/patterns/OptionRow";
import CompanyName from "@/components/ui/CompanyName";
import Field from "@/components/ui/Field";
import Icon from "@/components/ui/Icon";
import { ADMIN_INPUT_CLS, ADMIN_TEXTAREA_CLS } from "@/styles/forms";
import type { JobStatus } from "@/types/enums";
import {
  JOB_DESC_MAX,
  JOB_LOCATION_MAX,
  JOB_REQ_MAX_COUNT,
  JOB_REQ_MIN_COUNT,
  JOB_SHORT_DESC_MAX,
  JOB_TAG_MAX_COUNT,
  JOB_TITLE_MAX,
} from "@/types/jobs";

import {
  JOB_STATUSES,
  parseRequirements,
  parseTags,
  SALARY_MAX_DIGITS,
  statusNoteKeys,
  type JobFormErrors,
  type JobFormValues,
} from "../jobFormUtils";
import CompanyPicker from "./CompanyPicker";

import type { CompaniesState } from "../useJobForm";

const DESCRIPTION_ROWS = 6;
const REQUIREMENTS_ROWS = 5;

/** A titled group of the form: a fieldset whose legend is the group's name, a hairline above it. */
function Group({
  title,
  children,
  className = "",
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset className="border-t border-line pt-5 first:border-t-0 first:pt-0">
      <legend className="float-start mb-4 w-full text-(length:--text-body) font-medium text-fg">
        {title}
      </legend>
      <div className={`clear-both grid gap-4 ${className}`}>{children}</div>
    </fieldset>
  );
}

/**
 * The job form's fields, in four titled groups: the job, the monthly salary, its content, and
 * how it is published. Every one-line control is the admin's 46px input; every label is visible
 * and is the control's name; errors sit under their field (`Field`, `FieldError`).
 */
export default function JobFormFields({
  values,
  errors,
  set,
  isCreate,
  companies,
  onRetryCompanies,
  savedStatus,
  companyName,
}: {
  values: JobFormValues;
  errors: JobFormErrors;
  set: <K extends keyof JobFormValues>(key: K, value: JobFormValues[K]) => void;
  isCreate: boolean;
  companies: CompaniesState;
  onRetryCompanies: () => void;
  /** The job's status as saved (null when creating): what a status change is measured from. */
  savedStatus: JobStatus | null;
  /** Editing: the job's company, shown, not chosen (a job can't move to another company). */
  companyName?: string;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const statusLegendId = useId();
  const statusNotesId = useId();
  const notes = statusNoteKeys(savedStatus, values.status);
  const reqCount = parseRequirements(values.requirements).length;
  const tagCount = parseTags(values.tags).length;

  const text = (
    key: "title" | "location",
    label: string,
    max: number,
    extra: { placeholder?: string; autoComplete?: string } = {},
  ) => (
    <Field id={`job-${key}`} name={key} label={label} error={errors[key]}>
      <input
        id={`job-${key}`}
        type="text"
        maxLength={max}
        autoComplete={extra.autoComplete ?? "off"}
        placeholder={extra.placeholder}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className={ADMIN_INPUT_CLS}
      />
    </Field>
  );

  const salary = (key: "salary_min" | "salary_max", label: string) => (
    <Field id={`job-${key}`} name={key} label={label} error={errors[key]}>
      <input
        id={`job-${key}`}
        type="text"
        inputMode="numeric"
        dir="ltr"
        autoComplete="off"
        // Seven digits and a separator or two, typed as the admin would write it (25,000).
        maxLength={SALARY_MAX_DIGITS + 2}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
        className={`text-end ${ADMIN_INPUT_CLS}`}
      />
    </Field>
  );

  return (
    <div className="space-y-6">
      <Group title={t("admin:jobs.form.groups.job")} className="sm:grid-cols-2">
        {isCreate && (
          <CompanyPicker
            state={companies}
            value={values.company_id}
            onChange={(id) => set("company_id", id)}
            onRetry={onRetryCompanies}
            error={errors.company_id}
          />
        )}
        {!isCreate && companyName && (
          // Read-only: the sunken field without a control's border or chevron. (Copper on the
          // dialog's raised surface falls under 4.5:1; on the sunken fill it reads.)
          <div className="sm:col-span-2">
            <p className="text-xs text-(--field-label) sm:text-sm">{t("admin:jobs.fields.company")}</p>
            <p className="mt-1.5 flex h-control items-center rounded-control bg-surface-sunken px-3 text-(length:--text-body)">
              <CompanyName name={companyName} />
            </p>
          </div>
        )}
        {text("title", t("admin:jobs.fields.title"), JOB_TITLE_MAX)}
        {text("location", t("admin:jobs.fields.location"), JOB_LOCATION_MAX, {
          placeholder: t("admin:jobs.placeholders.location"),
        })}
      </Group>

      <Group title={t("admin:jobs.form.groups.salary")} className="grid-cols-2">
        {salary("salary_min", t("admin:jobs.form.salaryMin"))}
        {salary("salary_max", t("admin:jobs.form.salaryMax"))}
      </Group>

      <Group title={t("admin:jobs.form.groups.content")}>
        <Field
          id="job-short_description"
          name="short_description"
          label={t("admin:jobs.form.shortDescription")}
          hint={t("admin:jobs.form.shortDescriptionCount", {
            count: values.short_description.length,
            max: JOB_SHORT_DESC_MAX,
          })}
          error={errors.short_description}
        >
          <input
            id="job-short_description"
            type="text"
            maxLength={JOB_SHORT_DESC_MAX}
            autoComplete="off"
            value={values.short_description}
            onChange={(e) => set("short_description", e.target.value)}
            className={ADMIN_INPUT_CLS}
          />
        </Field>
        <Field
          id="job-description"
          name="description"
          label={t("admin:jobs.fields.description")}
          error={errors.description}
        >
          <textarea
            id="job-description"
            rows={DESCRIPTION_ROWS}
            maxLength={JOB_DESC_MAX}
            placeholder={t("admin:jobs.placeholders.description")}
            value={values.description}
            onChange={(e) => set("description", e.target.value)}
            className={ADMIN_TEXTAREA_CLS}
          />
        </Field>
        <Field
          id="job-requirements"
          name="requirements"
          label={t("admin:jobs.form.requirements")}
          hint={t("admin:jobs.form.requirementsCount", {
            count: reqCount,
            min: JOB_REQ_MIN_COUNT,
            max: JOB_REQ_MAX_COUNT,
          })}
          error={errors.requirements}
        >
          <textarea
            id="job-requirements"
            rows={REQUIREMENTS_ROWS}
            placeholder={t("admin:jobs.form.requirementsPlaceholder")}
            value={values.requirements}
            onChange={(e) => set("requirements", e.target.value)}
            className={ADMIN_TEXTAREA_CLS}
          />
        </Field>
        <Field
          id="job-tags"
          name="tags"
          label={t("admin:jobs.form.tags")}
          hint={t("admin:jobs.form.tagsCount", {
            count: tagCount,
            max: JOB_TAG_MAX_COUNT,
          })}
          error={errors.tags}
        >
          <input
            id="job-tags"
            type="text"
            autoComplete="off"
            placeholder={t("admin:jobs.form.tagsPlaceholder")}
            value={values.tags}
            onChange={(e) => set("tags", e.target.value)}
            className={ADMIN_INPUT_CLS}
          />
        </Field>
      </Group>

      <Group title={t("admin:jobs.form.groups.publishing")}>
        <fieldset
          aria-labelledby={statusLegendId}
          aria-describedby={notes.length > 0 ? statusNotesId : undefined}
        >
          <span id={statusLegendId} className="text-xs text-(--field-label) sm:text-sm">
            {t("admin:jobs.fields.status")}
          </span>
          <div className="mt-1.5 grid gap-2 sm:grid-cols-3">
            {JOB_STATUSES.map((s) => (
              <OptionRow
                key={s}
                type="radio"
                name="job-status"
                value={s}
                checked={values.status === s}
                onChange={() => set("status", s)}
                label={t(`admin:jobs.statusLabels.${s}`)}
              />
            ))}
          </div>
          <div id={statusNotesId} aria-live="polite">
            {notes.map((key) => (
              <p key={key} className="mt-2 flex items-start gap-2 text-small text-fg">
                <Icon name="info" size="sm" className="mt-0.5 shrink-0 text-fg-muted" />
                <span>{t(key)}</span>
              </p>
            ))}
          </div>
        </fieldset>
        <OptionRow
          type="checkbox"
          checked={values.is_featured}
          onChange={(on) => set("is_featured", on)}
          label={t("admin:jobs.form.featured")}
          hint={t("admin:jobs.form.featuredHint")}
        />
      </Group>
    </div>
  );
}
