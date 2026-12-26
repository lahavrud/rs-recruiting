import { useTranslation } from "react-i18next";

import Skeleton from "@/components/ui/Skeleton";

const STAGGER_MS = 120;

/** Placeholder at the height of three tall ledger rows, so loading does not shift the page. */
export default function LedgerSkeleton() {
  const { t } = useTranslation("common");
  return (
    <div role="status" aria-live="polite" aria-label={t("common:loading")} className="mt-12 space-y-3 wide:mt-[3.4rem]">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} shape="row" className="h-[160px]" delayMs={i * STAGGER_MS} />
      ))}
    </div>
  );
}
