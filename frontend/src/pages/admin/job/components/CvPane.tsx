import { useCallback, useRef, useState } from "react";

import { useCvZoom } from "../useCvZoom";
import { useZoomGestures } from "../useZoomGestures";
import CvZoomBar from "./CvZoomBar";
import PdfSheet from "./PdfSheet";

/**
 * The CV on the sheet with its zoom: the bar on top, the pages below it (PdfSheet), drawn again at
 * each level so the text stays sharp. Fills the sheet, which sizes and clips it.
 */
export default function CvPane(props: {
  blob: Blob;
  title: string;
  onFail: () => void;
  onReady?: () => void;
}) {
  const zoom = useCvZoom();
  const pane = useRef<HTMLDivElement>(null);
  const { preview, onKeyDown } = useZoomGestures(pane, zoom);
  const [at, setAt] = useState({ page: 1, pages: 1 });
  const onPage = useCallback(
    (page: number, pages: number) => setAt({ page, pages }),
    [],
  );
  return (
    <div ref={pane} onKeyDown={onKeyDown} className="absolute inset-0 flex flex-col">
      <CvZoomBar
        zoom={zoom.zoom}
        page={at.page}
        pages={at.pages}
        canZoomIn={zoom.canZoomIn}
        canZoomOut={zoom.canZoomOut}
        onZoomIn={zoom.zoomIn}
        onZoomOut={zoom.zoomOut}
        onFit={zoom.fit}
      />
      <div className="relative min-h-0 flex-1">
        <PdfSheet {...props} zoom={zoom.zoom} preview={preview} onPage={onPage} />
      </div>
    </div>
  );
}
