import { useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Icon from "@/components/ui/Icon";
import SettingsCard from "@/components/ui/SettingsCard";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import { apiErrorInfo, normalizeTotp, retryAfterMinutes, TOTP_LENGTH } from "@/utils/mfa";

import RecoveryCodesList from "../../components/RecoveryCodesList";
import { useMfaRecovery } from "../useSettingsData";

// At or below this many unused codes, nudge the admin to issue a new set.
const LOW_CODES = 3;

/** Replace the MFA recovery codes; needs a current authenticator code. */
export default function MfaRecoveryCard({ id }: { id?: string }) {
  const { t } = useTranslation("admin");
  const { remaining: loaded, loading, regenerate } = useMfaRecovery();
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // After a new set, the count is the new set's size; until then, what the server said.
  const [issued, setIssued] = useState<number | null>(null);
  const remaining = issued ?? loaded;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return; // Enter still submits while the button is pending
    setError(null);
    setIsSubmitting(true);
    try {
      const fresh = await regenerate(code);
      setCodes(fresh);
      setIssued(fresh.length);
      setCode("");
    } catch (err) {
      const { status, detail } = apiErrorInfo(err);
      const minutes = retryAfterMinutes(err);
      if (status === 401 && detail === "invalid_mfa_code") {
        setError(t("admin:mfa.recovery.invalidCode"));
      } else if (status === 429 && detail === "mfa_locked" && minutes) {
        setError(t("admin:mfa.recovery.lockedFor", { count: minutes }));
      } else if (status === 429) {
        setError(t("admin:mfa.recovery.tooManyAttempts"));
      } else {
        setError(t("admin:mfa.recovery.error"));
      }
      setCode("");
    } finally {
      setIsSubmitting(false);
    }
  }

  const isLow = remaining !== null && remaining <= LOW_CODES;

  return (
    <SettingsCard
      id={id}
      headingLevel={2}
      icon={<Icon name="security" size="sm" />}
      title={t("admin:mfa.recovery.title")}
    >
      <p className="mb-3 max-w-[62ch] text-(length:--text-small) text-fg-muted">
        {t("admin:mfa.recovery.body")}
      </p>
      {/* The count is still on its way: a link to this section waits for it (useSectionSpy). */}
      {loading && <span aria-busy="true" hidden />}
      {remaining !== null && !codes && (
        <p
          className={`mb-4 flex items-center gap-2 text-(length:--text-small) ${isLow ? "text-warning" : "text-fg-muted"}`}
          role={isLow ? "status" : undefined}
          data-testid="recovery-remaining"
        >
          {isLow && <Icon name="alert" size="sm" />}
          <span>
            {t("admin:mfa.recovery.remaining", { count: remaining })}
            {isLow && ` ${t("admin:mfa.recovery.low")}`}
          </span>
        </p>
      )}
      {codes ? (
        <div className="space-y-3">
          <p className="text-(length:--text-small) text-fg">{t("admin:mfa.recovery.newCodes")}</p>
          <RecoveryCodesList codes={codes} />
          <Button type="button" size="control-sm" onClick={() => setCodes(null)}>
            {t("admin:mfa.recovery.saved")}
          </Button>
        </div>
      ) : (
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={handleSubmit}>
          <Field
            id={id ? `${id}-code` : "mfa-recovery-code"}
            label={t("admin:mfa.recovery.codeLabel")}
            className="flex-1"
          >
            <input
              id={id ? `${id}-code` : "mfa-recovery-code"}
              dir="ltr"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="123456"
              value={code}
              aria-invalid={error ? true : undefined}
              onChange={(e) => setCode(normalizeTotp(e.target.value))}
              className={`text-center tracking-widest ${ADMIN_INPUT_CLS}`}
            />
          </Field>
          <Button
            type="submit"
            variant="secondary"
            size="control"
            pending={isSubmitting}
            disabled={code.length < TOTP_LENGTH}
          >
            {isSubmitting ? t("admin:mfa.recovery.generating") : t("admin:mfa.recovery.generate")}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-(length:--text-small) text-destructive">
          {error}
        </p>
      )}
      {!codes && (
        <p className="mt-3 text-(length:--fs-label) text-fg-muted">
          {t("admin:mfa.recovery.invalidatesOld")}
        </p>
      )}
    </SettingsCard>
  );
}
