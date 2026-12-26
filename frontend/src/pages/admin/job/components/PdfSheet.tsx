import { useEffect, useRef, useState } from "react";

import type { PDFDocumentProxy, PDFPageProxy } from "../pdfjsLoader";

/** Pages this far (px) below the visible area are drawn ahead of the scroll. */
const PRERENDER_MARGIN_PX = 600;
const FADE_MS = 150;

/**
 * The CV drawn by pdf.js onto canvases inside the paper sheet, instead of the
 * browser's PDF viewer in an iframe (whose dark frames, painted at unpredictable
 * times after `load`, flashed on the sheet). The sheet stays paper-coloured until
 * page 1 is drawn, then the pages fade in over 150 ms; later pages are drawn as
 * they scroll into view. pdf.js and its worker are loaded here, on demand.
 * No text layer: "read full screen" opens the ResumeViewer for selecting text.
 * `onFail` is called when pdf.js cannot open or draw the file.
 */
export default function PdfSheet({ blob, title, onFail, onReady }: { blob: Blob; title: string; onFail: () => void; onReady?: () => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const failRef = useRef(onFail);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    failRef.current = onFail;
    onReadyRef.current = onReady;
  }, [onFail, onReady]);

  useEffect(() => {
    let cancelled = false;
    let doc: PDFDocumentProxy | null = null;
    let task: { destroy: () => Promise<void> } | null = null;
    let observer: IntersectionObserver | null = null;

    async function draw(page: PDFPageProxy, canvas: HTMLCanvasElement, cssWidth: number) {
      const dpr = window.devicePixelRatio || 1;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: (cssWidth / base.width) * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport }).promise;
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
        const width = root.clientWidth || host.clientWidth;
        const first = await doc.getPage(1);
        const ratio = first.getViewport({ scale: 1 });
        const aspect = `${ratio.width} / ${ratio.height}`;

        const slots: { el: HTMLDivElement; canvas: HTMLCanvasElement; n: number; drawn: boolean }[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const el = document.createElement("div");
          el.style.aspectRatio = aspect;
          el.className = "border-b border-ink/10 last:border-b-0";
          const canvas = document.createElement("canvas");
          canvas.style.cssText = "display:block;width:100%;height:100%";
          el.append(canvas);
          host.append(el);
          slots.push({ el, canvas, n, drawn: false });
        }
        // Page 1 first; the sheet shows paper until it is on its canvas.
        await draw(first, slots[0].canvas, width);
        slots[0].drawn = true;
        if (cancelled) return;
        setReady(true);
        onReadyRef.current?.();

        observer = new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              const slot = slots.find((s) => s.el === entry.target);
              if (!entry.isIntersecting || !slot || slot.drawn || !doc) continue;
              slot.drawn = true;
              void doc
                .getPage(slot.n)
                .then((p) => draw(p, slot.canvas, width))
                .catch(() => undefined);
            }
          },
          { root, rootMargin: `${PRERENDER_MARGIN_PX}px 0px` },
        );
        slots.slice(1).forEach((s) => observer?.observe(s.el));
      } catch {
        if (!cancelled) failRef.current();
      }
    }
    void run();
    const host = pages.current;
    return () => {
      cancelled = true;
      observer?.disconnect();
      host?.replaceChildren();
      void task?.destroy();
    };
  }, [blob]);

  return (
    <div ref={scroller} className="absolute inset-0 overflow-y-auto" role="document" aria-label={title}>
      {/* LTR: a canvas's text direction inherits the page's RTL, and pdf.js draws some glyphs with
          fillText (fonts not embedded in the PDF, or any font when FontFace is on). In RTL each such
          glyph is right-aligned at its x and lands one glyph-width left: overlapping, garbled lines. */}
      <div
        ref={pages}
        dir="ltr"
        style={{ transitionDuration: `${FADE_MS}ms` }}
        className={`transition-opacity ${ready ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}
