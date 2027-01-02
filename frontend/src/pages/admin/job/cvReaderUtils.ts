// Which CV reader opens, and what kind of file a CV is, from what is known before it is downloaded.
// Small and free of React, so it is tested directly (see __tests__/cvReaderUtils.test.ts).

import { isIOS } from "@/utils/resume";

/** The pointer a touch-first device leads with: a finger (or none that can hover). */
const TOUCH_FIRST_QUERY = "(pointer: coarse), (any-hover: none)";

/** True on Android (any width: its Chrome draws no PDF in an iframe, phone or tablet). */
export function isAndroid(): boolean {
  return typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
}

/**
 * True on a device whose browser can't show a PDF in the ResumeViewer's iframe, or that is held in
 * the hand: iOS (WebKit draws no PDF from a blob: URL in an iframe), Android (Chrome draws none in
 * an iframe), and any touch-first screen (`pointer: coarse` or no hover), whatever its width.
 */
export function isTouchDevice(): boolean {
  if (isIOS() || isAndroid()) return true;
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(TOUCH_FIRST_QUERY).matches;
}

/**
 * True where "read full screen" opens the phone reader (CvReader: pdf.js, the desk's renderer, full
 * screen) rather than the ResumeViewer (the browser's own PDF viewer in an iframe, for text selection
 * and find): below the 900px breakpoint, and on a touch device at any width. A width alone is not
 * enough: an Android phone turned sideways is 915px wide, and a tablet wider.
 *
 * Decide it when the reader opens and keep it while it is open (the callers latch it): a rotation
 * must not swap an open reader for the other one, or close it.
 */
export function usesPhoneReader(isWide: boolean, touch: boolean = isTouchDevice()): boolean {
  return !isWide || touch;
}

export type CvKind = "pdf" | "docx" | "other";

/**
 * The kind of file, from the stored name's extension (the server keeps the uploaded extension:
 * `resumes/cv.pdf` → `resumes/<uuid>.pdf`), so the phone can say it before anything is downloaded.
 */
export function cvKindOf(resumePath: string): CvKind {
  const ext = resumePath.split("/").pop()?.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "pdf";
  if (ext === "docx") return "docx";
  return "other";
}
