import { useId } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import CompanyName from "@/components/ui/CompanyName";
import DropdownMenu, {
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/DropdownMenu";
import { fieldErrorId, fieldErrorProps } from "@/components/ui/fieldA11y";
import FieldError from "@/components/ui/FieldError";
import Icon from "@/components/ui/Icon";
import Skeleton from "@/components/ui/Skeleton";

import type { CompaniesState } from "../useJobForm";

const FIELD = "company_id";

/** Drawn like the form's inputs (height, border, sunken fill, quiet focus), so the column reads as one. */
const TRIGGER_CLS =
  "flex h-control w-full cursor-pointer items-center justify-between gap-2 rounded-control border border-(--input-border) bg-surface-sunken px-3 text-start text-(length:--text-body) text-fg " +
  "hover:border-fg/40 focus:border-(--input-focus-border) focus:outline-none aria-invalid:border-destructive";

/**
 * The company a new job is posted under, as a themed menu (a radio group, type-ahead by name)
 * rather than a native `<select>`, whose OS picker breaks the dark UI on a phone. The button's
 * name is the label and the chosen company ("חברה: אקמה"), its visible text in order.
 */
export default function CompanyPicker({
  state,
  value,
  onChange,
  onRetry,
  error,
}: {
  state: CompaniesState;
  value: number | null;
  onChange: (id: number) => void;
  onRetry: () => void;
  error?: string;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const labelId = useId();
  const buttonId = useId();

  let control;
  if (state.kind === "loading") {
    control = (
      <div role="status" aria-label={t("admin:jobs.form.companiesLoading")}>
        <Skeleton className="h-control w-full" />
      </div>
    );
  } else if (state.kind === "failed") {
    control = (
      <p className="flex min-h-control flex-wrap items-center gap-x-3 text-small text-fg">
        <span>{t("admin:jobs.errors.companiesLoadFailed")}</span>
        <Button
          type="button"
          variant="link"
          size="control-sm"
          onClick={onRetry}
          data-error-focus
        >
          {t("admin:jobPage.errors.retry")}
        </Button>
      </p>
    );
  } else if (state.companies.length === 0) {
    control = (
      <p
        className="flex min-h-control items-center text-small text-fg"
        tabIndex={-1}
        data-error-focus
      >
        {t("admin:jobs.form.noCompanies")}
      </p>
    );
  } else {
    const current = state.companies.find((c) => c.company_profile.id === value);
    control = (
      <DropdownMenu
        align="start"
        contentClassName="min-w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(22rem,60vh)] overflow-y-auto"
        trigger={
          <button
            id={buttonId}
            type="button"
            aria-labelledby={`${labelId} ${buttonId}`}
            data-error-focus
            {...fieldErrorProps(FIELD, error)}
            className={TRIGGER_CLS}
          >
            <span className="min-w-0 truncate">
              {current ? (
                <CompanyName name={current.company_profile.name} />
              ) : (
                <span className="text-placeholder">
                  {t("admin:jobs.form.companyPlaceholder")}
                </span>
              )}
            </span>
            <Icon name="chevron-down" size="sm" className="shrink-0 text-fg-muted" />
          </button>
        }
      >
        <DropdownMenuRadioGroup
          value={value == null ? "" : String(value)}
          onValueChange={(v) => onChange(Number(v))}
        >
          {state.companies.map((c) => (
            <DropdownMenuRadioItem
              key={c.company_profile.id}
              value={String(c.company_profile.id)}
            >
              {c.company_profile.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenu>
    );
  }

  return (
    <div data-field={FIELD} className="sm:col-span-2">
      <span
        id={labelId}
        className="flex items-center text-xs text-(--field-label) sm:text-sm"
      >
        {t("admin:jobs.fields.company")}
      </span>
      <div className="mt-1.5">{control}</div>
      <FieldError id={fieldErrorId(FIELD)} error={error} />
    </div>
  );
}
