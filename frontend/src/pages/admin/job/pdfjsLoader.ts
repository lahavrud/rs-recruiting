// The only module that imports pdf.js and its worker. It is reached through a dynamic
// import (see PdfSheet), so both live in their own lazy chunks and never in the entry chunk.
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

// One worker for every CV: it is parsed once (1.3 MB), not again for each candidate. A worker passed
// in is not torn down when a document is destroyed.
const worker = new pdfjs.PDFWorker();

// Fetched by pdf.js on demand, from the build's own `/assets/pdfjs-data/<version>/` (see pdfjsDataPlugin).
const DATA = `${import.meta.env.BASE_URL}assets/pdfjs-data/${pdfjs.version}/`;

/** The options every CV is opened with. Exported for the test that pins them. */
export const DOCUMENT_OPTIONS = {
  standardFontDataUrl: `${DATA}standard_fonts/`,
  cMapUrl: `${DATA}cmaps/`,
  cMapPacked: true,
  // JPEG2000, JBIG2 and CCITT images (scanned CVs) decode through this folder; without it the page draws
  // without the image and nothing reports a failure. The CSP's 'wasm-unsafe-eval' lets pdf.js compile
  // the wasm decoders; where wasm is blocked, it uses the JS fallbacks in the same folder (much slower).
  wasmUrl: `${DATA}wasm/`,
  // Glyphs are drawn as paths, not through the browser's FontFace: Chromium rejects some embedded
  // TrueType subsets (hinting programs) and then falls back to a system font with the wrong metrics,
  // which garbled the text ("F inancia lAdv isor"). Also keeps font loading independent of font-src.
  // The same garbling also comes from the canvas inheriting the page's RTL direction; PdfSheet draws
  // inside dir="ltr" for that, which fonts not embedded in the PDF need even with this option.
  disableFontFace: true,
  // No new Function(): script-src has no 'unsafe-eval'.
  isEvalSupported: false,
  // Arial, Times New Roman or Courier New not embedded in the PDF is drawn with the admin's own font
  // (canvas font "Arial", …), not pdf.js's bundled stand-ins (Liberation 1.07, Foxit), which have no
  // Hebrew: with those, a Hebrew CV in a non-embedded Arial lost every Hebrew word without a trace.
  // The browser also falls back per glyph, so no script is left blank. The bundled files still serve
  // Symbol and ZapfDingbats. pdf.js asserts that this pairs with FontFace and then catches the failure;
  // the canvas names the font itself, so nothing depends on that load.
  useSystemFonts: true,
};

export function getDocument(params: { data: ArrayBuffer }) {
  return pdfjs.getDocument({ ...params, ...DOCUMENT_OPTIONS, worker });
}
export type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
