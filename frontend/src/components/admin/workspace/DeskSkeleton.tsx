import { useTranslation } from "react-i18next";

/** The candidate area before data: same blocks and heights as the page, so it fills in without a shift. */
export default function DeskSkeleton() {
  const { t } = useTranslation("common");
  return (
    <div role="status" aria-label={t("common:loading")} className="mx-auto max-w-[768px] animate-pulse pb-24 pt-3 wide:pt-8">
      <div className="h-10 w-72 max-w-full rounded-sm bg-white/8" />
      <div className="mt-4 h-5 w-full max-w-lg rounded-sm bg-white/6" />
      <div className="mt-3 h-4 w-40 rounded-sm bg-white/6" />
      <div className="mt-6 h-16 rounded-sm bg-white/6" />
      <div className="mt-8 h-[560px] rounded-sm bg-canvas/10" />
    </div>
  );
}
