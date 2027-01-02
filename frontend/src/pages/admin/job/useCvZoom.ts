import { useCallback, useEffect, useState } from "react";

import { ZOOM_FIT, ZOOM_MAX, clampZoom, readStoredZoom, stepZoom, storeZoom } from "./cvZoomUtils";

/**
 * The CV's zoom level. It starts at the level the last CV was read at (localStorage), so the next
 * candidate opens at the same size, and every change is remembered. With `remember` off (the phone
 * reader, where a pinch is a moment's look) it opens at fit width and keeps nothing.
 */
export function useCvZoom({ remember = true }: { remember?: boolean } = {}) {
  const [zoom, setZoomState] = useState(() => (remember ? readStoredZoom() : ZOOM_FIT));

  useEffect(() => {
    if (remember) storeZoom(zoom);
  }, [zoom, remember]);

  const setZoom = useCallback((next: number) => setZoomState(clampZoom(next)), []);
  const zoomIn = useCallback(() => setZoomState((z) => stepZoom(z, 1)), []);
  const zoomOut = useCallback(() => setZoomState((z) => stepZoom(z, -1)), []);
  const fit = useCallback(() => setZoomState(ZOOM_FIT), []);

  return { zoom, setZoom, zoomIn, zoomOut, fit, canZoomIn: zoom < ZOOM_MAX, canZoomOut: zoom > ZOOM_FIT };
}
