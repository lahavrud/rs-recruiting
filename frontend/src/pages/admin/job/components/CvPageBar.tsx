import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";

/**
 * The phone reader's page bar, under the sheet where a thumb reaches it: "previous", the page at the
 * pane's middle ("3 / 10"), "next". Worded buttons, not icons with a tooltip: a tooltip opens under
 * its control, off the bottom of the screen. The page is also said in words to a screen reader, as
 * it changes.
 */
export default function CvPageBar({ page, pages, onStep }: { page: number; pages: number; onStep: (delta: 1 | -1) => void }) {
  const { t } = useTranslation("admin");
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-2 py-1">
      <Button type="button" variant="quiet" size="control-sm" onClick={() => onStep(-1)} inactive={page <= 1} className="gap-1.5">
        <Icon name="chevron-up" />
        {t("admin:jobPage.cv.prevPage")}
      </Button>
      <span data-testid="cv-page" className="text-small tabular-nums text-fg-muted">
        <span aria-hidden="true" dir="ltr">{`${page} / ${pages}`}</span>
        <span aria-live="polite" className="sr-only">
          {t("admin:jobPage.cv.page", { page, pages })}
        </span>
      </span>
      <Button type="button" variant="quiet" size="control-sm" onClick={() => onStep(1)} inactive={page >= pages} className="gap-1.5">
        {t("admin:jobPage.cv.nextPage")}
        <Icon name="chevron-down" />
      </Button>
    </div>
  );
}
