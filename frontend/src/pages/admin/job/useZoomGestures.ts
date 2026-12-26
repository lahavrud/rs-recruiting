import { type KeyboardEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { clampZoom, pinchZoom } from "./cvZoomUtils";

/** Wheel travel (px) per zoom step: one notch of a mouse wheel (~100px) is one step, a trackpad pinch several small ones. */
const WHEEL_PX_PER_STEP = 50;
/** `deltaMode` 1 counts lines (Firefox with a mouse wheel). */
const LINE_PX = 16;
const DOM_DELTA_LINE = 1;
/** Wheel travel older than this starts a new step: 30px now and 30px a minute later are not one step. */
const WHEEL_IDLE_MS = 200;

interface Zoom {
  zoom: number;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoom: (zoom: number) => void;
}

function spread(touches: TouchList): number {
  const [a, b] = [touches[0], touches[1]];
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

/**
 * Zoom from the hand, on the CV pane only (the rest of the page keeps the browser's own zoom):
 * - Ctrl+wheel (and a trackpad pinch, which Chromium and Firefox send as Ctrl+wheel) steps the level.
 * - Ctrl+= / Ctrl+− while focus is in the pane.
 * - A two-finger pinch on a touch screen scales the drawn pages with a CSS transform while the fingers
 *   move (`preview`, relative to `zoom`), and sets the level when they lift; the pages are then drawn
 *   again at that level, so the end result is sharp. The pane's `touch-action: pan-x pan-y` keeps the
 *   browser's own pinch (which would only enlarge the bitmap) out of it.
 */
export function useZoomGestures(paneRef: RefObject<HTMLElement | null>, { zoom, zoomIn, zoomOut, setZoom }: Zoom) {
  const [preview, setPreview] = useState(1);
  const latest = useRef({ zoom, zoomIn, zoomOut, setZoom });
  useEffect(() => {
    latest.current = { zoom, zoomIn, zoomOut, setZoom };
  }, [zoom, zoomIn, zoomOut, setZoom]);

  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    let wheel = 0;
    let wheelAt = 0;
    let pinch: { from: number; zoom: number; ratio: number } | null = null;

    // Not React's onWheel: it is passive, and only a non-passive listener can stop the page zoom.
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaMode === DOM_DELTA_LINE ? e.deltaY * LINE_PX : e.deltaY;
      // A pause or a change of direction starts over.
      if (e.timeStamp - wheelAt > WHEEL_IDLE_MS || Math.sign(delta) !== Math.sign(wheel)) wheel = 0;
      wheelAt = e.timeStamp;
      wheel += delta;
      if (Math.abs(wheel) < WHEEL_PX_PER_STEP) return;
      if (wheel < 0) latest.current.zoomIn();
      else latest.current.zoomOut();
      wheel = 0;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      pinch = { from: spread(e.touches), zoom: latest.current.zoom, ratio: 1 };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2 || pinch.from === 0) return;
      e.preventDefault();
      pinch.ratio = spread(e.touches) / pinch.from;
      setPreview(clampZoom(pinch.zoom * pinch.ratio) / pinch.zoom);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!pinch || e.touches.length >= 2) return;
      latest.current.setZoom(pinchZoom(pinch.zoom, pinch.ratio));
      setPreview(1);
      pinch = null;
    };

    pane.addEventListener("wheel", onWheel, { passive: false });
    pane.addEventListener("touchstart", onTouchStart, { passive: true });
    pane.addEventListener("touchmove", onTouchMove, { passive: false });
    pane.addEventListener("touchend", onTouchEnd);
    pane.addEventListener("touchcancel", onTouchEnd);
    return () => {
      pane.removeEventListener("wheel", onWheel);
      pane.removeEventListener("touchstart", onTouchStart);
      pane.removeEventListener("touchmove", onTouchMove);
      pane.removeEventListener("touchend", onTouchEnd);
      pane.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [paneRef]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      if (e.key === "=" || e.key === "+") {
        e.preventDefault();
        zoomIn();
      } else if (e.key === "-") {
        e.preventDefault();
        zoomOut();
      }
    },
    [zoomIn, zoomOut],
  );

  return { preview, onKeyDown };
}
