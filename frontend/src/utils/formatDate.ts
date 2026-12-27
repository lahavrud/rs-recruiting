const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const DAYS_PER_MONTH = 30;

const rtf = new Intl.RelativeTimeFormat("he", { numeric: "auto" });

/**
 * ICU's Hebrew data writes the dual with its number in brackets ("לפני שעתיים (2)",
 * "לפני חודשיים (2)"); the word already says it. A no-op where ICU adds nothing.
 */
const DUAL_SUFFIX = /\s*\(\d+\)$/;

export function formatTimeAgo(iso: string): string {
  const diffMs = new Date(iso).getTime() - Date.now();
  const diffSecs = Math.round(diffMs / MS_PER_SECOND);
  const diffMins = Math.round(diffSecs / SECONDS_PER_MINUTE);
  const diffHours = Math.round(diffMins / MINUTES_PER_HOUR);
  const diffDays = Math.round(diffHours / HOURS_PER_DAY);
  const format = (value: number, unit: Intl.RelativeTimeFormatUnit) => rtf.format(value, unit).replace(DUAL_SUFFIX, "");
  // Under a minute is "now": a count of seconds ("לפני 82 שניות") is noise for a list of sessions or applications.
  if (Math.abs(diffSecs) < SECONDS_PER_MINUTE) return format(0, "second");
  if (Math.abs(diffHours) < 2) return format(diffMins, "minute");
  // From a day on, days: "אתמול", not "לפני 29 שעות".
  if (Math.abs(diffHours) < HOURS_PER_DAY) return format(diffHours, "hour");
  if (Math.abs(diffDays) < DAYS_PER_MONTH) return format(diffDays, "day");
  return format(Math.round(diffDays / DAYS_PER_MONTH), "month");
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateLong(iso: string): string {
  return new Date(iso).toLocaleDateString("he-IL", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

/** Compact day/month label for chart X-axis ticks (e.g. "5/6"). */
export function formatDateShort(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

/** Long Hebrew date for dashboard hero (e.g. "יום שני, 27 ביוני 2026"). */
export function formatTodayHebrew(): string {
  return new Date().toLocaleDateString("he-IL", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}
