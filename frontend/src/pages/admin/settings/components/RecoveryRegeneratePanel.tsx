import { useEffect, useRef, useState, type FormEvent } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import { normalizeTotp, TOTP_LENGTH } from "@/utils/mfa";

import RecoveryCodesList from "../../components/RecoveryCodesList";
import { recoveryError } from "../recoveryUtils";

interface Props {
  /** Prefix of the field's id. */
  id: string;
  /** Issues a new set for this authenticator code; rejects with the API error. */
  regenerate: (code: string) => Promise<string[]>;
  /** A new set was issued: the row's count becomes its size. */
  onIssued: (count: number) => void;
  /** Cancel, or the new codes were saved: the row closes the panel and takes focus back. */
  onClose: () => void;
}

/**
 * What opens under the recovery row: one sentence, the authenticator-code field and confirm/cancel;
 * after a success, the new codes once, with copy and download, and "שמרתי". Focus starts in the
 * field, and moves to "שמרתי" when the field is replaced by the codes.
 */
export default function RecoveryRegeneratePanel({ id, regenerate, onIssued, onClose }: Props) {
  const { t } = useTranslation("admin");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const saved = useRef<HTMLButtonElement>(null);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (codes) saved.current?.focus();
  }, [codes]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (isSubmitting) return; // Enter still submits while the button is pending
    setError(null);
    setIsSubmitting(true);
    try {
      const fresh = await regenerate(code);
      setCodes(fresh);
      onIssued(fresh.length);
      setCode("");
    } catch (err) {
      const { key, count } = recoveryError(err);
      setError(t(key, { count }));
      setCode("");
      input.current?.focus();
    } finally {
      setIsSubmitting(false);
    }
  }

  const fieldId = `${id}-code`;
  return (
    <div className="space-y-3 pt-4">
      {codes ? (
        <>
          <p className="text-(length:--text-small) text-fg">{t("admin:mfa.recovery.newCodes")}</p>
          <RecoveryCodesList codes={codes} />
          <Button ref={saved} type="button" size="control-sm" onClick={onClose}>
            {t("admin:mfa.recovery.saved")}
          </Button>
        </>
      ) : (
        <>
          <p className="max-w-[62ch] text-(length:--text-small) text-fg-muted">{t("admin:mfa.recovery.invalidatesOld")}</p>
          <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={handleSubmit}>
            <Field id={fieldId} label={t("admin:mfa.recovery.codeLabel")} className="sm:max-w-64 sm:flex-1">
              <input
                ref={input}
                id={fieldId}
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
            <div className="flex gap-2">
              <Button
                type="submit"
                variant="secondary"
                size="control"
                pending={isSubmitting}
                disabled={code.length < TOTP_LENGTH}
              >
                {isSubmitting ? t("admin:mfa.recovery.generating") : t("admin:mfa.recovery.generate")}
              </Button>
              <Button type="button" variant="quiet" size="control" onClick={onClose}>
                {t("admin:mfa.recovery.cancel")}
              </Button>
            </div>
          </form>
        </>
      )}
      {error && (
        <p role="alert" className="text-(length:--text-small) text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
