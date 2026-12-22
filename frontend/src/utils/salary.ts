import type { TFunction } from "i18next";

interface SalaryFormatOptions {
  /** Append "/חודש" to the currency sign (job detail); cards show "₪" alone. */
  perMonth?: boolean;
}

/** Formats a salary range for display, e.g. "12,000–15,000 ₪/חודש".
 *  Returns null when neither bound is set (caller decides the fallback).
 *
 *  The two-bound template (`common:salaryFormat.range`) wraps "min–max" in
 *  LRI…PDI (U+2066…U+2069). Without the isolate, the en dash is a bidi neutral
 *  in the RTL page, so the browser lays the two numbers out right-to-left and
 *  the range reads "15,000–12,000". Keep the isolate in the template. */
export function formatSalary(
  t: TFunction,
  min: number | null,
  max: number | null,
  { perMonth = false }: SalaryFormatOptions = {},
): string | null {
  if (min == null && max == null) return null;
  const fmt = (n: number) => n.toLocaleString("he-IL");
  const unit = t(perMonth ? "common:salaryFormat.unitPerMonth" : "common:salaryFormat.unit");
  if (min != null && max != null) {
    return t("common:salaryFormat.range", { min: fmt(min), max: fmt(max), unit });
  }
  if (min != null) return t("common:salaryFormat.from", { amount: fmt(min), unit });
  return t("common:salaryFormat.upTo", { amount: fmt(max!), unit });
}
