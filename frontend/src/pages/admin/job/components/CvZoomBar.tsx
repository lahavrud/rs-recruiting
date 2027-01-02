import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import Tooltip from "@/components/ui/Tooltip";

import { formatZoom } from "../cvZoomUtils";

/**
 * Zoom for the CV: out, the level, in, and back to fit width; and, for a CV of more than one page, the
 * page at the pane's middle ("עמוד 1 מתוך 2"). A quiet strip on top of the sheet, never over the text.
 * `showPage={false}`: the page is said elsewhere (the phone reader's page bar). `touchTips={false}`
 * (the phone reader): a tapped button's tip shows only while pressed, not left over the CV.
 */
export default function CvZoomBar({
  zoom,
  page,
  pages,
  canZoomIn,
  canZoomOut,
  onZoomIn,
  onZoomOut,
  onFit,
  showPage = true,
  touchTips = true,
}: {
  zoom: number;
  page: number;
  pages: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  showPage?: boolean;
  touchTips?: boolean;
}) {
  const { t } = useTranslation("admin");
  return (
    <div
      role="toolbar"
      aria-label={t("admin:jobPage.cv.zoom.bar")}
      // Above the sheet (`relative z-10`): a pressed button scales (a transform), which makes it its own
      // stacking context, so its tooltip's z-index would count only inside it and the PDF canvas, later
      // in the page, would paint over the tip while it is pressed (a touch's only way to see it).
      className="relative z-10 flex shrink-0 items-center gap-1 border-b border-line px-2"
    >
      <Button
        type="button"
        variant="quiet"
        size="icon"
        onClick={onZoomOut}
        inactive={!canZoomOut}
        aria-label={t("admin:jobPage.cv.zoom.out")}
        className="group relative"
      >
        <Icon name="zoom-out" />
        <Tooltip label={t("admin:jobPage.cv.zoom.out")} touchFocus={touchTips} />
      </Button>
      <output
        aria-live="polite"
        dir="ltr"
        className="min-w-14 text-center text-small tabular-nums text-fg-muted"
      >
        {formatZoom(zoom)}
      </output>
      <Button
        type="button"
        variant="quiet"
        size="icon"
        onClick={onZoomIn}
        inactive={!canZoomIn}
        aria-label={t("admin:jobPage.cv.zoom.in")}
        className="group relative"
      >
        <Icon name="zoom-in" />
        <Tooltip label={t("admin:jobPage.cv.zoom.in")} touchFocus={touchTips} />
      </Button>
      <div className="ms-auto flex items-center gap-2">
        {pages > 1 && showPage && (
          <span data-testid="cv-page" className="text-small tabular-nums text-fg-muted">
            {t("admin:jobPage.cv.page", { page, pages })}
          </span>
        )}
        <Button
          type="button"
          variant="quiet"
          size="control-sm"
          onClick={onFit}
          inactive={!canZoomOut}
        >
          {t("admin:jobPage.cv.zoom.fit")}
        </Button>
      </div>
    </div>
  );
}
