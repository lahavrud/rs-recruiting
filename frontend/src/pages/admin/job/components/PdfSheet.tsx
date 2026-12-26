import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { NO_EDGES, paneEdges, sameEdges } from "../cvScrollUtils";
import { anchorScroll, renderScale, scrollLeftFor, startOf } from "../cvZoomUtils";
import { usePaneResize } from "../usePaneResize";
import { useScrollCue } from "../useScrollCue";
import PaneFades from "./PaneFades";

import type { PDFDocumentProxy } from "../pdfjsLoader";

/**
 * The current page is the one crossing a thin band at the pane's vertical middle (a band, not a line,
 * so a page that only touches it still counts).
 */
const CURRENT_PAGE_MARGIN = "-49.5% 0px -49.5% 0px";
/** Pages this far (px) below the visible area are drawn ahead of the scroll. */
const PRERENDER_MARGIN_PX = 600;
const FADE_MS = 150;
/** A burst of zoom steps (clicks, a wheel spin) is drawn once, at the level it ends on. */
const REDRAW_DEBOUNCE_MS = 150;
const CANVAS_CSS = "display:block;width:100%;height:100%";

interface Slot {
  el: HTMLDivElement;
  canvas: HTMLCanvasElement;
  n: number;
  /** The pdf.js scale on the canvas now, and the one being drawn (null: none). */
  scale: number | null;
  wanted: number | null;
  task: { cancel: () => void } | null;
  /** Within the prerender margin of the pane: drawn again when the zoom changes. */
  visible: boolean;
}

/** Frees a canvas's bitmap now rather than at GC: a zoomed page can hold 100+ MB. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** How far the pane is scrolled from its inline start (the right edge in Hebrew) and from the top. */
function scrollOf(root: HTMLElement) {
  const rtl = getComputedStyle(root).direction === "rtl";
  return { start: startOf(root.scrollLeft, rtl), top: root.scrollTop, rtl };
}

/**
 * The CV drawn by pdf.js onto canvases inside the paper sheet, instead of the
 * browser's PDF viewer in an iframe (whose dark frames, painted at unpredictable
 * times after `load`, flashed on the sheet). The sheet stays paper-coloured until
 * page 1 is drawn, then the pages fade in over 150 ms; later pages are drawn as
 * they scroll into view. pdf.js and its worker are loaded here, on demand.
 * No text layer: "read full screen" opens the ResumeViewer for selecting text.
 * `onFail` is called when pdf.js cannot open or draw the file.
 *
 * Zoom (`zoom`, 1 = fit width): the pages are laid out `zoom` times the pane's width and drawn again
 * at that size in device pixels, never stretched, so the text is sharp at every level. A new drawing
 * goes onto a fresh canvas that replaces the old one when done (no blank flash), and a drawing a newer
 * level has made stale is cancelled. Past the pane's width the sheet scrolls sideways, starting at the
 * right edge where a Hebrew CV begins; a change of level keeps the point at the pane's centre in place.
 * `preview` scales the drawn pages with CSS during a pinch, until the fingers lift and set `zoom`.
 *
 * So the reader can tell there is more: the pages sit apart on a darker ground with an edge (page 2's
 * top shows when page 1 ends), the edges with more CV beyond them fade (PaneFades), the scrollbar is
 * always shown, `onPage` reports the page at the pane's middle, and the first CV of a session that
 * overflows peeks once (useScrollCue).
 */
export default function PdfSheet({
  blob,
  title,
  zoom = 1,
  preview = 1,
  onFail,
  onReady,
  onPage,
}: {
  blob: Blob;
  title: string;
  zoom?: number;
  preview?: number;
  onFail: () => void;
  onReady?: () => void;
  /** The page at the pane's middle, and how many there are (called when either changes). */
  onPage?: (page: number, pages: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const zoomRef = useRef(zoom);
  const shownZoom = useRef(zoom);
  const redraw = useRef<() => void>(() => undefined);
  const scrolled = useRef({ start: 0, top: 0 });
  const [edges, setEdges] = useState(NO_EDGES);
  const failRef = useRef(onFail);
  const onReadyRef = useRef(onReady);
  const onPageRef = useRef(onPage);
  useEffect(() => {
    failRef.current = onFail;
    onReadyRef.current = onReady;
    onPageRef.current = onPage;
  }, [onFail, onReady, onPage]);

  /** Which edges have more CV beyond them: read after every scroll, zoom, resize and the first page. */
  const measure = useCallback(() => {
    const root = scroller.current;
    if (!root) return;
    const next = paneEdges({
      scrollTop: root.scrollTop,
      scrollHeight: root.scrollHeight,
      clientHeight: root.clientHeight,
      start: scrollOf(root).start,
      scrollWidth: root.scrollWidth,
      clientWidth: root.clientWidth,
      clientLeft: root.clientLeft,
    });
    setEdges((prev) => (sameEdges(prev, next) ? prev : next));
  }, []);
  // One debounce for every reason to draw again: a new level, a resize, a new device pixel ratio.
  const redrawTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const scheduleRedraw = useCallback(() => {
    clearTimeout(redrawTimer.current);
    redrawTimer.current = setTimeout(() => redraw.current(), REDRAW_DEBOUNCE_MS);
  }, []);
  useEffect(() => () => clearTimeout(redrawTimer.current), []);
  usePaneResize(
    scroller,
    useCallback(() => {
      measure();
      scheduleRedraw();
    }, [measure, scheduleRedraw]),
  );
  useScrollCue({ ready, scroller, pages, scrolled });

  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    let task: { destroy: () => Promise<void> } | null = null;
    let observer: IntersectionObserver | null = null;
    let pageObserver: IntersectionObserver | null = null;
    const slots: Slot[] = [];

    /** Draws the page at the current zoom, unless it is already drawn (or being drawn) at that scale. */
    async function draw(slot: Slot) {
      if (!doc) return;
      const page = await doc.getPage(slot.n);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const scale = renderScale({
        pageWidth: base.width,
        pageHeight: base.height,
        // The pane's width is the page's width at "fit", read at each draw; a resize or a new device
        // pixel ratio draws the pages near the pane again (usePaneResize).
        paneWidth: scroller.current?.clientWidth || pages.current?.clientWidth || 0,
        zoom: zoomRef.current,
        dpr: window.devicePixelRatio || 1,
      });
      if (scale === slot.wanted) return;
      slot.task?.cancel();
      slot.task = null;
      slot.wanted = null;
      if (scale === slot.scale) return;
      const viewport = page.getViewport({ scale });
      // Drawn while detached, then swapped in: a detached canvas has no RTL ancestor, so its text
      // direction is ltr (see the host's dir below). Never draw through an OffscreenCanvas: it
      // resolves to rtl here, which shifts fillText glyphs.
      const canvas = document.createElement("canvas");
      canvas.style.cssText = CANVAS_CSS;
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const task = page.render({ canvas, viewport });
      slot.task = task;
      slot.wanted = scale;
      try {
        await task.promise;
      } catch (err) {
        if (slot.task !== task || cancelled) {
          // Superseded by a newer level, or unmounted: not a failure. Free its bitmap now, not at GC.
          release(canvas);
          return;
        }
        slot.task = null;
        slot.wanted = null;
        release(canvas);
        throw err;
      }
      // pdf.js's cancel is cooperative: a superseded render can still finish. Never swap it in.
      if (slot.task !== task || cancelled) {
        release(canvas);
        return;
      }
      slot.task = null;
      slot.wanted = null;
      slot.scale = scale;
      const old = slot.canvas;
      slot.el.replaceChildren(canvas);
      slot.canvas = canvas;
      release(old);
    }

    async function run() {
      try {
        const { getDocument } = await import("../pdfjsLoader");
        // The bytes come from the resume cache's Blob (memory): no second download, and no fetch of a
        // blob: URL, which the production CSP (connect-src) blocks.
        const data = await blob.arrayBuffer();
        const loading = getDocument({ data });
        task = loading;
        // Unmounted while the chunk and bytes were loading: the cleanup ran before there was a task.
        if (cancelled) {
          void loading.destroy();
          return;
        }
        doc = await loading.promise;
        if (cancelled) return;
        const host = pages.current;
        const root = scroller.current;
        if (!host || !root) return;
        const first = await doc.getPage(1);
        const ratio = first.getViewport({ scale: 1 });
        const aspect = `${ratio.width} / ${ratio.height}`;

        for (let n = 1; n <= doc.numPages; n++) {
          const el = document.createElement("div");
          el.style.aspectRatio = aspect;
          el.className = "border-b border-ink/10 last:border-b-0";
          const canvas = document.createElement("canvas");
          canvas.style.cssText = CANVAS_CSS;
          el.append(canvas);
          host.append(el);
          slots.push({
            el,
            canvas,
            n,
            scale: null,
            wanted: null,
            task: null,
            visible: n === 1,
          });
        }
        // Page 1 first; the sheet shows paper until it is on its canvas.
        await draw(slots[0]);
        if (cancelled) return;
        setReady(true);
        onReadyRef.current?.();
        onPageRef.current?.(1, slots.length);
        measure();

        // Later pages are drawn as they near the pane; on a change of zoom, the pages near it are drawn
        // again and the others when they come near.
        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const slot = slots.find((s) => s.el === entry.target);
              if (!slot) continue;
              slot.visible = entry.isIntersecting;
              if (slot.visible) void draw(slot).catch(() => undefined);
            }
          },
          { root, rootMargin: `${PRERENDER_MARGIN_PX}px 0px` },
        );
        slots.forEach((s) => observer?.observe(s.el));

        pageObserver = new IntersectionObserver(
          (entries) => {
            const at = entries
              .filter((e) => e.isIntersecting)
              .map((e) => slots.find((s) => s.el === e.target)?.n);
            const page = at[at.length - 1];
            if (page) onPageRef.current?.(page, slots.length);
          },
          { root, rootMargin: CURRENT_PAGE_MARGIN },
        );
        if (slots.length > 1) slots.forEach((s) => pageObserver?.observe(s.el));
        redraw.current = () =>
          slots
            .filter((s) => s.visible)
            .forEach((s) => void draw(s).catch(() => undefined));
      } catch {
        if (!cancelled) failRef.current();
      }
    }
    void run();
    const host = pages.current;
    return () => {
      cancelled = true;
      redraw.current = () => undefined;
      slots.forEach((s) => {
        s.task?.cancel();
        release(s.canvas);
      });
      observer?.disconnect();
      pageObserver?.disconnect();
      host?.replaceChildren();
      void task?.destroy();
    };
  }, [blob, measure]);

  // A new level: the pages are already laid out at it (the width below); keep the centre point in
  // place now, before paint, and draw them sharp once the level settles.
  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const factor = zoom / shownZoom.current;
    shownZoom.current = zoom;
    const root = scroller.current;
    if (root && factor !== 1) {
      const next = anchorScroll(
        { ...scrolled.current, width: root.clientWidth, height: root.clientHeight },
        factor,
      );
      root.scrollTop = next.top;
      root.scrollLeft = scrollLeftFor(next.start, scrollOf(root).rtl);
      scrolled.current = scrollOf(root);
    }
    measure();
    scheduleRedraw();
  }, [zoom, measure, scheduleRedraw]);

  // A pinch in progress: scale the drawn pages about the pane's centre, as the level it ends on will.
  useLayoutEffect(() => {
    const host = pages.current;
    const root = scroller.current;
    if (!host || !root) return;
    if (preview === 1) {
      host.style.transform = "";
      return;
    }
    const { start, top, rtl } = scrollOf(root);
    const x = start + root.clientWidth / 2;
    host.style.transformOrigin = `${rtl ? `calc(100% - ${x}px)` : `${x}px`} ${top + root.clientHeight / 2}px`;
    host.style.transform = `scale(${preview})`;
  }, [preview]);

  return (
    <>
      <div
        ref={scroller}
        // Focusable, so the keyboard can scroll it and Ctrl+= / Ctrl+− zoom it after a click on the CV.
        tabIndex={0}
        onScroll={(e) => {
          scrolled.current = scrollOf(e.currentTarget);
          measure();
        }}
        // Native pinch would only enlarge the bitmap: the pane handles pinch itself (useZoomGestures).
        // `scrollbar-quiet`: thin and always shown, so the pane reads as scrollable before any scroll.
        className="scrollbar-quiet absolute inset-0 touch-pan-x touch-pan-y overflow-auto focus-visible:-outline-offset-2"
        role="document"
        aria-label={title}
      >
        {/* LTR: pdf.js draws some glyphs with fillText (fonts not embedded in the PDF, or any font when
          FontFace is on), and on an RTL canvas each such glyph is right-aligned at its x and lands one
          glyph-width left: overlapping, garbled lines. Pages are drawn on detached canvases, which are
          LTR already; this dir guards any canvas drawn in place (say, painted progressively after
          being attached), which would otherwise inherit the app's RTL. */}
        <div
          ref={pages}
          dir="ltr"
          style={{ width: `${zoom * 100}%`, transitionDuration: `${FADE_MS}ms` }}
          // Pages apart on a darker ground, each with an edge: the next page's top shows where one ends.
          className={`space-y-3 bg-canvas-dark *:bg-canvas *:ring-1 *:ring-ink/15 transition-opacity ${ready ? "opacity-100" : "opacity-0"}`}
        />
      </div>
      <PaneFades edges={edges} />
    </>
  );
}
