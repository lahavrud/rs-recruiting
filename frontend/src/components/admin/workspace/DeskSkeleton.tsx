import { useTranslation } from "react-i18next";

import Skeleton from "@/components/ui/Skeleton";

/** The candidate area before data: same blocks and heights as the page, so it fills in without a shift. */
export default function DeskSkeleton() {
  const { t } = useTranslation("common");
  return (
    <div role="status" aria-label={t("common:loading")} className="mx-auto max-w-[768px] pb-24 pt-3 wide:pt-8">
      <Skeleton shape="line" className="h-10 w-72 max-w-full" />
      <Skeleton shape="line" className="mt-4 h-5 w-full max-w-lg" />
      <Skeleton shape="line" className="mt-3 h-4 w-40" />
      <Skeleton className="mt-6 h-16" />
      <Skeleton className="mt-8 h-[560px]" />
    </div>
  );
}
