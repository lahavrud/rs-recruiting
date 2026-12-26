import { useCallback, useEffect, useState } from "react";

import { ZOOM_FIT, ZOOM_MAX, clampZoom, readStoredZoom, stepZoom, storeZoom } from "./cvZoomUtils";

/**
 * The CV's zoom level. It starts at the level the last CV was read at (localStorage), so the next
 * candidate opens at the same size, and every change is remembered.
 */
export function useCvZoom() {
  const [zoom, setZoomState] = useState(() => readStoredZoom());

  useEffect(() => storeZoom(zoom), [zoom]);

  const setZoom = useCallback((next: number) => setZoomState(clampZoom(next)), []);
  const zoomIn = useCallback(() => setZoomState((z) => stepZoom(z, 1)), []);
  const zoomOut = useCallback(() => setZoomState((z) => stepZoom(z, -1)), []);
  const fit = useCallback(() => setZoomState(ZOOM_FIT), []);

  return { zoom, setZoom, zoomIn, zoomOut, fit, canZoomIn: zoom < ZOOM_MAX, canZoomOut: zoom > ZOOM_FIT };
}
