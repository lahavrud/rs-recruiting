import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";

import { formatZoom } from "../cvZoomUtils";

/**
 * The bar sits on the paper, so its buttons paint in the sheet's ink: the semantic tokens the `quiet`
 * variant reads are remapped to the inherited text colour (currentColor resolves where it is used).
 * That holds whatever names the sheet's own colour, so it survives the paper theme.
 * TODO: once the design-system paper theme (`data-theme="paper"` on the sheet) is on main, drop this
 * scope: the theme remaps these tokens itself, and a second local mapping would drift from it.
 */
const INK_SCOPE =
  "[--color-fg:currentColor] [--color-fg-muted:color-mix(in_oklab,currentColor_68%,transparent)] [--color-wash-hover:color-mix(in_oklab,currentColor_8%,transparent)] [--color-wash-selected:color-mix(in_oklab,currentColor_14%,transparent)]";

function Glyph({ d }: { d: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5 fill-none stroke-current stroke-[1.6]"
      strokeLinecap="round"
    >
      <path d={d} />
    </svg>
  );
}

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
      className={`${INK_SCOPE} flex shrink-0 items-center gap-1 border-b border-current/10 px-2`}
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
        <Glyph d="M6 12h12" />
      </Button>
      <output
        aria-live="polite"
        dir="ltr"
        className="min-w-14 text-center text-[14px] tabular-nums text-fg-muted"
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
        <Glyph d="M6 12h12M12 6v12" />
      </Button>
      <div className="ms-auto flex items-center gap-2">
        {pages > 1 && (
          <span
            data-testid="cv-page"
            className="text-[14px] tabular-nums text-fg-muted"
          >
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
