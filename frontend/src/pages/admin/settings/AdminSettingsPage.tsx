import { useState } from "react";

import { useTranslation } from "react-i18next";

import SessionsSection from "@/components/ui/SessionsSection";
import { usePageTitle } from "@/hooks/usePageTitle";

import MfaRecoveryCard from "./components/MfaRecoveryCard";
import PasswordCard from "./components/PasswordCard";
import ProfileCard from "./components/ProfileCard";
import SettingsIndex from "./components/SettingsIndex";
import { SETTINGS_SECTIONS } from "./settingsSections";
import { useSectionSpy } from "./useSectionSpy";

const SECTION_IDS = SETTINGS_SECTIONS.map((s) => s.id);

/**
 * The admin's settings: their own details, password and the account's security. A wide screen
 * shows the index of sections beside the cards; a phone shows it as a row above them.
 */
export default function AdminSettingsPage() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:settings.title"));
  const { active, select } = useSectionSpy(SECTION_IDS);
  // A password change ends every other session: the list below reads itself again.
  const [sessionsKey, setSessionsKey] = useState(0);

  return (
    <div className="mx-auto max-w-[1180px] pb-16 pt-2 sm:pt-6">
      <header className="mb-8 sm:mb-10">
        <h1
          data-page-heading
          className="font-display text-(length:--text-headline) leading-tight font-black text-fg focus:outline-none"
        >
          {t("admin:settings.title")}
        </h1>
        <p className="mt-3 max-w-[56ch] text-(length:--text-body) text-fg-muted">{t("admin:settings.subtitle")}</p>
        <span aria-hidden="true" className="brass-hairline mt-5 block h-px w-[min(420px,70%)]" />
      </header>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 wide:grid-cols-[13rem_minmax(0,46rem)] wide:gap-12">
        <SettingsIndex active={active} onSelect={select} />
        <div className="space-y-6">
          <ProfileCard id="profile" />
          <PasswordCard id="password" onChanged={() => setSessionsKey((k) => k + 1)} />
          <SessionsSection id="sessions" headingLevel={2} reloadKey={sessionsKey} />
          <MfaRecoveryCard id="recovery" />
        </div>
      </div>
    </div>
  );
}
