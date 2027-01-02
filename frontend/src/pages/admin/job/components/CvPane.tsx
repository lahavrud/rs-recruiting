import { useCallback, useRef, useState } from "react";

import { stepPage } from "../cvScrollUtils";
import { useCvZoom } from "../useCvZoom";
import { useZoomGestures } from "../useZoomGestures";
import CvPageBar from "./CvPageBar";
import CvZoomBar from "./CvZoomBar";
import PdfSheet, { type PdfNav } from "./PdfSheet";

/**
 * The CV on the sheet with its zoom: the bar on top, the pages below it (PdfSheet), drawn again at
 * each level so the text stays sharp. Fills the sheet, which sizes and clips it.
 *
 * `pageNav` (the phone reader) moves the page count into a page bar under the sheet, with "previous"
 * and "next", and opens at fit width without remembering the level (a phone's pinch is a moment's
 * look); `maxPixels` caps a page's canvas (a phone's memory budget).
 */
export default function CvPane({
  pageNav = false,
  ...props
}: {
  blob: Blob;
  title: string;
  onFail: () => void;
  onReady?: () => void;
  pageNav?: boolean;
  maxPixels?: number;
}) {
  const zoom = useCvZoom({ remember: !pageNav });
  const pane = useRef<HTMLDivElement>(null);
  const nav = useRef<PdfNav | null>(null);
  const { preview } = useZoomGestures(pane, zoom);
  const [at, setAt] = useState({ page: 1, pages: 1 });
  const onPage = useCallback(
    (page: number, pages: number) => setAt({ page, pages }),
    [],
  );
  const onStep = useCallback(
    (delta: 1 | -1) => {
      const page = stepPage(at.page, at.pages, delta);
      nav.current?.goTo(page);
      // Said at once: the middle-of-pane observer agrees once the scroll lands.
      setAt((prev) => ({ ...prev, page }));
    },
    [at.page, at.pages],
  );
  return (
    <div ref={pane} className="absolute inset-0 flex flex-col">
      <CvZoomBar
        zoom={zoom.zoom}
        page={at.page}
        pages={at.pages}
        canZoomIn={zoom.canZoomIn}
        canZoomOut={zoom.canZoomOut}
        onZoomIn={zoom.zoomIn}
        onZoomOut={zoom.zoomOut}
        onFit={zoom.fit}
        showPage={!pageNav}
        touchTips={!pageNav}
      />
      <div className="relative min-h-0 flex-1">
        <PdfSheet
          {...props}
          zoom={zoom.zoom}
          preview={preview}
          onPage={onPage}
          nav={nav}
        />
      </div>
      {pageNav && at.pages > 1 && <CvPageBar page={at.page} pages={at.pages} onStep={onStep} />}
    </div>
  );
}
