// The only module that imports pdf.js and its worker. It is reached through a dynamic
// import (see PdfSheet), so both live in their own lazy chunks and never in the entry chunk.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// One worker for every CV: it is parsed once (1.3 MB), not again for each candidate. A worker passed
// in is not torn down when a document is destroyed.
const worker = new pdfjs.PDFWorker();

export function getDocument(params: { data: ArrayBuffer }) {
  return pdfjs.getDocument({ ...params, worker });
}
export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
