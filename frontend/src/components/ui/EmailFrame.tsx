import { useCallback, useEffect, useRef, useState } from "react";

import { cx } from "@/design/cx";

/** Until the email has laid out: about one screen of a short email. */
const INITIAL_HEIGHT_PX = 480;

/**
 * An email as its recipient will see it: the server-rendered HTML in a sandboxed frame (no
 * scripts, no navigation, no forms), sized to its content so the surrounding panel scrolls rather
 * than the frame. `allow-same-origin` only lets this page read the frame's height; with scripts
 * off, nothing inside can use it. The email keeps its own light colours: it is a preview of the
 * real thing, not themed.
 */
export default function EmailFrame({ html, title, className }: { html: string; title: string; className?: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(INITIAL_HEIGHT_PX);

  const measure = useCallback(() => {
    const doc = frame.current?.contentDocument;
    if (doc?.documentElement) setHeight(doc.documentElement.scrollHeight);
  }, []);

  // The frame's width follows the dialog (a phone rotating, a window resizing), and the email reflows.
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <iframe
      ref={frame}
      title={title}
      srcDoc={html}
      sandbox="allow-same-origin"
      onLoad={measure}
      style={{ height }}
      className={cx("block w-full rounded-control border border-line bg-surface-panel", className)}
    />
  );
}
