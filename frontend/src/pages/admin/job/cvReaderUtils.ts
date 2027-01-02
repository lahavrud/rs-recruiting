// Which CV reader opens, and what kind of file a CV is, from what is known before it is downloaded.
// Pure, so it is tested without a DOM (see __tests__/cvReaderUtils.test.ts).

import { isIOS } from "@/utils/resume";

/**
 * True where "read full screen" opens the phone reader (CvReader: pdf.js, the desk's renderer, full
 * screen) rather than the ResumeViewer (the browser's own PDF viewer in an iframe): a screen narrower
 * than the 900px breakpoint, and iOS at any width, whose WebKit draws no PDF from a blob: URL in an
 * iframe (the ResumeViewer could only hand it to the share sheet). Android Chrome draws none in an
 * iframe either, and only a phone is narrower than the breakpoint.
 */
export function usesPhoneReader(isWide: boolean, ios: boolean = isIOS()): boolean {
  return !isWide || ios;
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
