// The only module that imports pdf.js and its worker. It is reached through a dynamic
// import (see PdfSheet), so both live in their own lazy chunks and never in the entry chunk.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const { getDocument } = pdfjs;
export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
