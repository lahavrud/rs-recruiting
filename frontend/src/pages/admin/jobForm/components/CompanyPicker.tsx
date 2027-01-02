import { useEffect, useId, useRef } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import CompanyName from "@/components/ui/CompanyName";
import DropdownMenu, {
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
} from "@/components/ui/DropdownMenu";
import { fieldErrorId, fieldErrorProps } from "@/components/ui/fieldA11y";
import FieldError from "@/components/ui/FieldError";
import Icon from "@/components/ui/Icon";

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

  // The trigger is there from the first frame (while the companies load, too), so the dialog's
  // opening focus lands on it, the first field, and stays on the same button once they arrive.
  // If the load fails (or there is no company) the button goes: focus moves to what replaces it.
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const triggerHadFocus = useRef(false);
  // Called with null as the button is taken out, while it is still in the document: that is
  // the moment to know whether it had focus (removing it moves focus to <body>, with no blur).
  const triggerRef = (el: HTMLButtonElement | null) => {
    if (el) {
      trigger.current = el;
      // Back from a failed load: the retry that had focus is gone, so the button takes it.
      if (retryHadFocus.current) {
        retryHadFocus.current = false;
        el.focus();
      }
    } else triggerHadFocus.current = trigger.current != null && document.activeElement === trigger.current;
  };
  // The same for the retry button, which a retry replaces with the (loading) picker button.
  const retry = useRef<HTMLButtonElement | null>(null);
  const retryHadFocus = useRef(false);
  const retryRef = (el: HTMLButtonElement | null) => {
    if (el) retry.current = el;
    else retryHadFocus.current = retry.current != null && document.activeElement === retry.current;
  };
  const hasTrigger = state.kind === "loading" || (state.kind === "ready" && state.companies.length > 0);
  useEffect(() => {
    if (hasTrigger || !triggerHadFocus.current) return;
    triggerHadFocus.current = false;
    // Where removal left it: <body>, or the dialog itself (its focus trap catches it). Not a
    // control the admin has moved to since.
    const active = document.activeElement;
    if (!active || !active.matches("input, textarea, select, button, a[href]"))
      wrapper.current?.querySelector<HTMLElement>("[data-error-focus]")?.focus();
  }, [hasTrigger]);

  let control;
  if (state.kind === "failed") {
    control = (
      <p className="flex min-h-control flex-wrap items-center gap-x-3 text-small text-fg">
        <span>{t("admin:jobs.errors.companiesLoadFailed")}</span>
        <Button ref={retryRef} type="button" variant="link" size="control-sm" onClick={onRetry} data-error-focus>
          {t("admin:jobPage.errors.retry")}
        </Button>
      </p>
    );
  } else if (!hasTrigger) {
    control = (
      <p className="flex min-h-control items-center text-small text-fg" tabIndex={-1} data-error-focus>
        {t("admin:jobs.form.noCompanies")}
      </p>
    );
  } else {
    const isLoading = state.kind === "loading";
    const companies = state.kind === "ready" ? state.companies : [];
    const current = companies.find((c) => c.company_profile.id === value);
    control = (
      <DropdownMenu
        align="start"
        contentClassName="min-w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(22rem,60vh)] overflow-y-auto"
        trigger={
          <button
            id={buttonId}
            type="button"
            aria-labelledby={`${labelId} ${buttonId}`}
            aria-busy={isLoading || undefined}
            data-error-focus
            data-dialog-field
            ref={triggerRef}
            {...fieldErrorProps(FIELD, error)}
            className={TRIGGER_CLS}
          >
            <span className="min-w-0 truncate">
              {current ? (
                <CompanyName name={current.company_profile.name} />
              ) : (
                <span className="text-placeholder">
                  {t(isLoading ? "admin:jobs.form.companiesLoading" : "admin:jobs.form.companyPlaceholder")}
                </span>
              )}
            </span>
            <Icon name="chevron-down" size="sm" className="shrink-0 text-fg-muted" />
          </button>
        }
      >
        {isLoading ? (
          <DropdownMenuItem disabled onSelect={() => undefined}>
            {t("admin:jobs.form.companiesLoading")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup value={value == null ? "" : String(value)} onValueChange={(v) => onChange(Number(v))}>
            {companies.map((c) => (
              <DropdownMenuRadioItem key={c.company_profile.id} value={String(c.company_profile.id)}>
                {c.company_profile.name}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenu>
    );
  }

  return (
    <div ref={wrapper} data-field={FIELD} className="sm:col-span-2">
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
