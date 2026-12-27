import { useEffect, useRef, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import ExpandRow from "@/components/admin/patterns/ExpandRow";
import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import { useToast } from "@/hooks/useToast";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import { apiErrorInfo, normalizeTotp, retryAfterMinutes } from "@/utils/mfa";

import { passwordErrors, type PasswordFields } from "../settingsFormUtils";
import { usePasswordChange } from "../useSettingsData";

import type { TFunction } from "i18next";

const EMPTY: PasswordFields = { current: "", next: "", confirm: "", code: "" };

type Errors = Partial<Record<keyof PasswordFields | "form", string>>;

/** The API's answer, as the field it is about and the message to show there. */
function errorsFor(err: unknown, t: TFunction<["admin", "publicJobs"]>): Errors {
  const { status, detail } = apiErrorInfo(err);
  const minutes = retryAfterMinutes(err);
  if (status === 401 && detail === "current_password_incorrect") {
    return { current: t("admin:settings.password.errors.wrongCurrent") };
  }
  if (status === 401 && detail === "invalid_mfa_code") {
    return { code: t("admin:settings.password.errors.invalidCode") };
  }
  if (status === 429 && detail === "mfa_locked" && minutes) {
    return { code: t("admin:mfa.recovery.lockedFor", { count: minutes }) };
  }
  if (status === 429) return { form: t("admin:settings.password.errors.tooMany") };
  return { form: t("admin:settings.password.errors.generic") };
}

/**
 * Change the password, inline under its row. It asks for the current password and a current
 * authenticator code: a session left open somewhere must not be enough to take the account (the
 * server requires both). `onChanged` runs after a change the server accepted, which ended every
 * other session. Opening moves focus to the first field; cancel and success return it to the row's button.
 */
export default function PasswordRow({ id, onChanged }: { id: string; onChanged?: () => void }) {
  const { t } = useTranslation(["admin", "publicJobs"] as const);
  const toast = useToast();
  const change = usePasswordChange();
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<PasswordFields>(EMPTY);
  const [errors, setErrors] = useState<Errors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  function close() {
    setOpen(false);
    setFields(EMPTY);
    setErrors({});
    trigger.current?.focus();
  }

  function set(key: keyof PasswordFields, value: string) {
    setFields((f) => ({ ...f, [key]: value }));
    // Typing in a field answers its error; the rest stay until the next try.
    setErrors((e) => (e[key] || e.form ? { ...e, [key]: undefined, form: undefined } : e));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return;
    const found = passwordErrors(fields);
    if (Object.keys(found).length > 0) {
      setErrors(Object.fromEntries(Object.entries(found).map(([k, key]) => [k, t(key)])));
      return;
    }
    setErrors({});
    setIsSubmitting(true);
    try {
      await change({ current_password: fields.current, new_password: fields.next, mfa_code: fields.code });
      toast.success(t("admin:settings.password.changed"));
      close();
      onChanged?.();
    } catch (err) {
      setErrors(errorsFor(err, t));
      // A code is good once: a refused one is cleared so the next try types a fresh one.
      setFields((f) => ({ ...f, code: "" }));
    } finally {
      setIsSubmitting(false);
    }
  }

  const input = (key: keyof PasswordFields, autoComplete: string) => ({
    id: `settings-password-${key}`,
    type: "password" as const,
    autoComplete,
    value: fields[key],
    "aria-invalid": errors[key] ? true : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
    className: ADMIN_INPUT_CLS,
  });

  return (
    <ExpandRow
      id={id}
      label={t("admin:settings.password.title")}
      status={<p className="mt-0.5 text-(length:--text-small) text-fg-muted">{t("admin:settings.password.status")}</p>}
      actionLabel={t("admin:settings.password.change")}
      open={open}
      onToggle={() => (open ? close() : setOpen(true))}
      actionRef={trigger}
    >
      <PasswordForm
        input={input}
        errors={errors}
        code={fields.code}
        onCode={(value) => set("code", normalizeTotp(value))}
        isSubmitting={isSubmitting}
        onSubmit={handleSubmit}
        onCancel={close}
      />
    </ExpandRow>
  );
}

interface FormProps {
  input: (key: keyof PasswordFields, autoComplete: string) => React.InputHTMLAttributes<HTMLInputElement>;
  errors: Errors;
  code: string;
  onCode: (value: string) => void;
  isSubmitting: boolean;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}

function PasswordForm({ input, errors, code, onCode, isSubmitting, onSubmit, onCancel }: FormProps) {
  const { t } = useTranslation(["admin", "publicJobs"] as const);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <form noValidate onSubmit={onSubmit} className="max-w-md space-y-4 pt-4">
      <p className="text-(length:--text-small) text-fg-muted">{t("admin:settings.password.body")}</p>
      <Field id="settings-password-current" label={t("admin:settings.password.current")} error={errors.current}>
        <input ref={first} {...input("current", "current-password")} />
      </Field>
      <Field
        id="settings-password-next"
        label={t("admin:settings.password.new")}
        error={errors.next}
        hint={errors.next ? undefined : t("admin:settings.password.newHint")}
      >
        <input {...input("next", "new-password")} />
      </Field>
      <Field id="settings-password-confirm" label={t("admin:settings.password.confirm")} error={errors.confirm}>
        <input {...input("confirm", "new-password")} />
      </Field>
      <Field
        id="settings-password-code"
        label={t("admin:settings.password.code")}
        error={errors.code}
        hint={errors.code ? undefined : t("admin:settings.password.codeHint")}
      >
        <input
          id="settings-password-code"
          dir="ltr"
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="123456"
          value={code}
          aria-invalid={errors.code ? true : undefined}
          onChange={(e) => onCode(e.target.value)}
          className={`max-w-48 text-center tracking-widest ${ADMIN_INPUT_CLS}`}
        />
      </Field>
      {errors.form && (
        <p role="alert" className="text-(length:--text-small) text-destructive">
          {errors.form}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" size="control-sm" pending={isSubmitting}>
          {t("admin:settings.password.submit")}
        </Button>
        <Button type="button" variant="quiet" size="control-sm" onClick={onCancel}>
          {t("admin:settings.password.cancel")}
        </Button>
      </div>
    </form>
  );
}
