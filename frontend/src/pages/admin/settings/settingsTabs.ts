/** The settings page's tabs, in order; the first is the default (no `?tab=`). */
export const SETTINGS_TABS = ["profile", "security"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export function tabFromParam(value: string | null): SettingsTab | null {
  return SETTINGS_TABS.find((tab) => tab === value) ?? null;
}

/**
 * Links from before the tabs named a section of the single page (`#password`, `#sessions`,
 * `#recovery`): each belongs to a tab, and the element with that id is where the page lands.
 */
const LEGACY_HASHES: Record<string, SettingsTab> = {
  profile: "profile",
  password: "security",
  sessions: "security",
  recovery: "security",
};

/** The tab and element id an old section link (`#password`) names, if any. */
export function legacyAnchor(hash: string): { tab: SettingsTab; anchor: string } | null {
  const anchor = hash.replace(/^#/, "");
  const tab = LEGACY_HASHES[anchor];
  return tab ? { tab, anchor } : null;
}
