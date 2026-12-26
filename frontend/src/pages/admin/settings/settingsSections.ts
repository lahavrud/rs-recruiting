import type { IconName } from "@/components/ui/Icon";

/** The settings page's sections, in page order: each is a card with this anchor id, listed in the index. */
export interface SettingsSection {
  id: string;
  /** Full i18n key (namespace included) of the card's title, which the index repeats. */
  labelKey: string;
  icon: IconName;
}

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "profile", labelKey: "admin:settings.profile.title", icon: "account" },
  { id: "password", labelKey: "admin:settings.password.title", icon: "key" },
  { id: "sessions", labelKey: "ui:sessions.title", icon: "desktop" },
  { id: "recovery", labelKey: "admin:mfa.recovery.title", icon: "security" },
];

/** The section a URL hash names, if any (`#password` → "password"). */
export function sectionFromHash(hash: string): string | null {
  const id = hash.replace(/^#/, "");
  return SETTINGS_SECTIONS.some((s) => s.id === id) ? id : null;
}

/**
 * The section being read: the last one whose top has passed `line` (px from the viewport top),
 * or the last section once the page can scroll no further. `tops` are in page order.
 */
export function currentSection(tops: number[], line: number, atBottom: boolean): number {
  if (atBottom) return tops.length - 1;
  let current = 0;
  tops.forEach((top, i) => {
    if (top <= line) current = i;
  });
  return current;
}
