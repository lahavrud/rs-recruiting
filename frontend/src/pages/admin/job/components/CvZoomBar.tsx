import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";

import { formatZoom } from "../cvZoomUtils";

/**
 * Zoom for the CV: out, the level, in, and back to fit width; and, for a CV of more than one page, the
 * page at the pane's middle ("עמוד 1 מתוך 2"). A quiet strip on top of the sheet, never over the text.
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
}: {
  zoom: number;
  page: number;
  pages: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
}) {
  const { t } = useTranslation("admin");
  return (
    <div
      role="toolbar"
      aria-label={t("admin:jobPage.cv.zoom.bar")}
      className="flex shrink-0 items-center gap-1 border-b border-line px-2"
    >
      <Button
        type="button"
        variant="quiet"
        size="icon"
        onClick={onZoomOut}
        aria-disabled={!canZoomOut}
        data-limit={!canZoomOut || undefined}
        aria-label={t("admin:jobPage.cv.zoom.out")}
        title={t("admin:jobPage.cv.zoom.out")}
      >
        <Icon name="zoom-out" />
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
        aria-disabled={!canZoomIn}
        data-limit={!canZoomIn || undefined}
        aria-label={t("admin:jobPage.cv.zoom.in")}
        title={t("admin:jobPage.cv.zoom.in")}
      >
        <Icon name="zoom-in" />
      </Button>
      <div className="ms-auto flex items-center gap-2">
        {pages > 1 && (
          <span data-testid="cv-page" className="text-small tabular-nums text-fg-muted">
            {t("admin:jobPage.cv.page", { page, pages })}
          </span>
        )}
        <Button
          type="button"
          variant="quiet"
          size="control-sm"
          onClick={onFit}
          aria-disabled={!canZoomOut}
          data-limit={!canZoomOut || undefined}
        >
          {t("admin:jobPage.cv.zoom.fit")}
        </Button>
      </div>
    </div>
  );
}
