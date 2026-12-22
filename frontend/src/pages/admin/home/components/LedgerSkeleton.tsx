import { useTranslation } from "react-i18next";

/** Placeholder at the height of three tall ledger rows, so loading does not shift the page. */
export default function LedgerSkeleton() {
  const { t } = useTranslation("common");
  return (
    <div role="status" aria-live="polite" aria-label={t("common:loading")} className="mt-12 space-y-3 wide:mt-[3.4rem]">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-[160px] animate-pulse bg-admin-row"
          style={{ animationDelay: `${i * 120}ms` }}
        />
      ))}
    </div>
  );
}
