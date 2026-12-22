import type { TFunction } from "i18next";

const MS_PER_DAY = 86_400_000;
const DAYS_PER_WEEK = 7;
const DAYS_PER_MONTH = 30;
const DAYS_PER_YEAR = 365;

/** "היום", "אתמול", "לפני יומיים", "לפני חודש", "לפני 3 חודשים" ...
 *
 *  Coarse day buckets for list rows (applications, dashboard). The Hebrew
 *  singular and dual forms ("לפני חודש", "לפני חודשיים") come from i18next
 *  plural keys (`_one` / `_two` / `_other`), so pass `count`, never a
 *  pre-formatted number. Not Intl.RelativeTimeFormat: its Hebrew output
 *  differs between ICU versions ("לפני חודשיים (2)", "החודש שעבר"). */
export function formatDaysAgo(iso: string, t: TFunction): string {
  const days = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / MS_PER_DAY));
  if (days === 0) return t("candidate:applications.relative.today");
  if (days === 1) return t("candidate:applications.relative.yesterday");
  if (days < DAYS_PER_WEEK) return t("candidate:applications.relative.daysAgo", { count: days });
  if (days < DAYS_PER_MONTH) {
    return t("candidate:applications.relative.weeksAgo", {
      count: Math.floor(days / DAYS_PER_WEEK),
    });
  }
  if (days < DAYS_PER_YEAR) {
    return t("candidate:applications.relative.monthsAgo", {
      count: Math.floor(days / DAYS_PER_MONTH),
    });
  }
  return t("candidate:applications.relative.yearsAgo", {
    count: Math.floor(days / DAYS_PER_YEAR),
  });
}
