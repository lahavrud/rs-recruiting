import axios from "axios";

import { fetchResumeBlob } from "@/services/adminCandidates";
import { isInlinePreviewable } from "@/utils/resume";

/**
 * Object URLs of recently opened CVs, so a candidate's PDF is already in the
 * browser when their page opens (the next one is warmed during the
 * confirmation hold). A small least-recently-used cache; URLs are revoked on
 * eviction.
 */
const MAX_ENTRIES = 6;

/** `other`: a file the sheet cannot draw (a DOCX); its Blob is kept for the reader's download. */
export type ResumeSource = { kind: "pdf"; url: string; blob: Blob } | { kind: "other"; blob: Blob };

const cache = new Map<string, Promise<ResumeSource>>();
const urls = new Map<string, string>();

export function fileKeyOf(resumePath: string): string {
  return resumePath.split("/").pop() ?? resumePath;
}

function evict() {
  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next().value as string;
    cache.delete(oldest);
    const url = urls.get(oldest);
    if (url) URL.revokeObjectURL(url);
    urls.delete(oldest);
  }
}

/** The CV as an inline-previewable URL, or `{kind:"other"}` when it cannot render inline. Rejects when the fetch fails. */
export function loadResume(resumePath: string): Promise<ResumeSource> {
  const key = fileKeyOf(resumePath);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const request = fetchResumeBlob(key).then((blob): ResumeSource => {
    if (!isInlinePreviewable(blob.type, key)) return { kind: "other", blob };
    const url = URL.createObjectURL(blob);
    urls.set(key, url);
    // The Blob is kept for pdf.js: the object URL cannot be fetched under the production CSP (connect-src has no blob:).
    return { kind: "pdf", url, blob };
  });
  // A failed fetch is not remembered, so opening the candidate tries again.
  request.catch(() => cache.delete(key));
  cache.set(key, request);
  evict();
  return request;
}

/** The row names a file that storage no longer has (a 404 from the resume endpoint), as opposed to a failed fetch. */
export function isMissingFile(err: unknown): boolean {
  return axios.isAxiosError(err) && err.response?.status === 404;
}

/** Fetch ahead of need; errors are ignored (the page will try again). */
export function prefetchResume(resumePath: string | null | undefined): void {
  if (resumePath) loadResume(resumePath).catch(() => undefined);
}
