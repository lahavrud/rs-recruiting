import { useEffect, useState } from "react";

const WIDE_QUERY = "(min-width: 900px)";

function read(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return true;
  return window.matchMedia(WIDE_QUERY).matches;
}

/**
 * True at desktop widths. The admin job page shows list and card side by side
 * when wide, and as two separate screens when not. Defaults to wide where
 * `matchMedia` is missing (jsdom).
 */
export function useIsWide(): boolean {
  const [isWide, setIsWide] = useState(read);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(WIDE_QUERY);
    const onChange = () => setIsWide(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return isWide;
}
