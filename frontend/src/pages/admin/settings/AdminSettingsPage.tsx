import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router-dom";

import Tabs, { TabPanel } from "@/components/ui/Tabs";
import { usePageTitle } from "@/hooks/usePageTitle";

import ProfileTab from "./components/ProfileTab";
import SecurityTab from "./components/SecurityTab";
import { legacyAnchor, tabFromParam, type SettingsTab } from "./settingsTabs";

const TABS_ID = "settings";

/**
 * The admin's settings: tabs (profile, security) under the page title, each one centred column of
 * grouped rows. The tab is in the URL (`?tab=security`; profile has none). An old section link
 * (`#password`, `#sessions`, `#recovery`) opens its tab and lands on that row.
 */
export default function AdminSettingsPage() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:settings.title"));
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const legacy = legacyAnchor(hash);
  const tab: SettingsTab = tabFromParam(params.get("tab")) ?? legacy?.tab ?? "profile";
  // A password change ends every other session: the list reads itself again.
  const [sessionsKey, setSessionsKey] = useState(0);

  // An old link's row: scroll to it and focus it (as the index's links did), once, when the page opens.
  const [anchor] = useState(() => legacy?.anchor ?? null);
  useEffect(() => {
    const el = anchor ? document.getElementById(anchor) : null;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, [anchor]);

  const tabs = [
    { id: "profile", label: t("admin:settings.tabs.profile") },
    { id: "security", label: t("admin:settings.tabs.security") },
  ];

  return (
    <div className="mx-auto max-w-[44rem] pb-16 pt-2 sm:pt-6">
      <header className="mb-6 sm:mb-8">
        <h1
          data-page-heading
          className="font-display text-(length:--text-headline) leading-tight font-black text-fg focus:outline-none"
        >
          {t("admin:settings.title")}
        </h1>
        <p className="mt-3 max-w-[56ch] text-(length:--text-body) text-fg-muted">{t("admin:settings.subtitle")}</p>
      </header>
      <Tabs
        idBase={TABS_ID}
        label={t("admin:settings.tabs.label")}
        tabs={tabs}
        value={tab}
        onChange={(id) => setParams(id === "profile" ? {} : { tab: id }, { replace: true })}
      />
      <div className="pt-8">
        <TabPanel idBase={TABS_ID} tab="profile" selected={tab === "profile"}>
          <ProfileTab />
        </TabPanel>
        <TabPanel idBase={TABS_ID} tab="security" selected={tab === "security"}>
          <SecurityTab sessionsKey={sessionsKey} onPasswordChanged={() => setSessionsKey((k) => k + 1)} />
        </TabPanel>
      </div>
    </div>
  );
}
