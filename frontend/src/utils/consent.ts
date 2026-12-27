export type ConsentChoices = { analytics: boolean };

const KEY = "cookie_consent";

export function getConsent(): ConsentChoices | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "analytics" in parsed &&
      typeof (parsed as Record<string, unknown>).analytics === "boolean"
    ) {
      return parsed as ConsentChoices;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveConsent(choices: ConsentChoices): void {
  localStorage.setItem(KEY, JSON.stringify(choices));
}

/** The visitor granted analytics (nothing is stored before the banner's choice). */
export function analyticsAllowed(): boolean {
  return getConsent()?.analytics === true;
}

type GtmWindow = { gtag?: (...args: unknown[]) => void; __rsLoadGtm?: () => void };

/**
 * Applies the banner's choice to Google Tag Manager. GTM is loaded only once analytics is
 * granted (vite.config.ts injects `__rsLoadGtm`, and calls it at page load only for a stored
 * grant), so nothing reaches Google before consent.
 */
export function applyGtmConsent(analytics: boolean): void {
  const w = window as unknown as GtmWindow;
  if (typeof w.gtag === "function") {
    w.gtag("consent", "update", {
      analytics_storage: analytics ? "granted" : "denied",
    });
  }
  if (analytics) w.__rsLoadGtm?.();
}
