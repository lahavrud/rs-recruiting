import { useTranslation } from "react-i18next";

import ExpandRow from "@/components/admin/patterns/ExpandRow";
import SettingsGroup from "@/components/admin/patterns/SettingsGroup";
import SessionsSection from "@/components/ui/SessionsSection";

import { useMfaStatus, useRegenerateRecoveryCodes } from "../useSettingsData";
import MfaRecoveryRow from "./MfaRecoveryRow";
import PasswordRow from "./PasswordRow";

/** The security tab: the password, two-step verification with its recovery codes, and signed-in devices. */
export default function SecurityTab({ sessionsKey, onPasswordChanged }: { sessionsKey: number; onPasswordChanged: () => void }) {
  const { t } = useTranslation("admin");
  const { enabled, remaining } = useMfaStatus();
  const regenerate = useRegenerateRecoveryCodes();

  return (
    <div className="space-y-10">
      <SettingsGroup title={t("admin:settings.security.group")}>
        <PasswordRow id="password" onChanged={onPasswordChanged} />
        <ExpandRow
          label={t("admin:settings.security.mfa")}
          status={
            enabled === null ? undefined : (
              <p className="mt-0.5 text-(length:--text-small) text-fg-muted">
                {enabled ? t("admin:settings.security.mfaOn") : t("admin:settings.security.mfaOff")}
              </p>
            )
          }
        />
        <MfaRecoveryRow id="recovery" remaining={remaining} regenerate={regenerate} />
      </SettingsGroup>
      <SessionsSection id="sessions" variant="group" reloadKey={sessionsKey} />
    </div>
  );
}
