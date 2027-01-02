import { useId, useState } from "react";

import { useTranslation } from "react-i18next";

import CheckboxField from "@/components/ui/CheckboxField";
import Icon from "@/components/ui/Icon";
import SettingsCard from "@/components/ui/SettingsCard";
import { setStatusEmails, type CandidateMeRead } from "@/services/candidate";

/**
 * The status-update emails (decline, job closed) on or off (#1287). The same
 * switch the unsubscribe link in those emails turns off. Everything else the
 * site sends (confirmations, security, account) is essential and stays on.
 */
export default function EmailPreferencesSection({
  me,
  onChange,
}: {
  me: CandidateMeRead;
  onChange: (next: CandidateMeRead) => void;
}) {
  const { t } = useTranslation("candidate");
  const hintId = useId();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  const enabled = !me.status_emails_off_at;

  async function handleChange(next: boolean) {
    setBusy(true);
    setState("idle");
    try {
      onChange(await setStatusEmails(next));
      setState("saved");
    } catch {
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsCard
      icon={<Icon name="mail" size="sm" />}
      title={t("candidate:profile.emailPreferences.title")}
    >
      <div className="flex flex-col gap-2">
        <CheckboxField
          checked={enabled}
          onChange={handleChange}
          disabled={busy}
          describedBy={hintId}
          label={t("candidate:profile.emailPreferences.statusEmails")}
        />
        <p id={hintId} className="text-xs text-white/55">
          {t("candidate:profile.emailPreferences.hint")}
        </p>
        <div className="text-[11px]" role="status" aria-live="polite">
          {state === "saved" && (
            <p className="text-copper">
              {t(
                enabled
                  ? "candidate:profile.emailPreferences.savedOn"
                  : "candidate:profile.emailPreferences.savedOff",
              )}
            </p>
          )}
          {state === "error" && (
            <p className="text-danger">{t("candidate:profile.emailPreferences.error")}</p>
          )}
        </div>
      </div>
    </SettingsCard>
  );
}
