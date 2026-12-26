import { describe, expect, it, vi } from "vitest";

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn(() => ({ promise: Promise.resolve({}) })) }));
vi.mock("pdfjs-dist", () => ({
  version: "9.9.9",
  GlobalWorkerOptions: {},
  PDFWorker: class {},
  getDocument,
}));
vi.mock("pdfjs-dist/build/pdf.worker.min.mjs?url", () => ({ default: "/assets/worker.mjs" }));

import { getDocument as open } from "../pdfjsLoader";

describe("pdfjsLoader.getDocument", () => {
  it("opens every CV with the standard fonts and CMaps served from the build, and no FontFace or eval", () => {
    open({ data: new ArrayBuffer(8) });
    const opts = (getDocument.mock.calls[0] as unknown as [Record<string, unknown>])[0];
    expect(opts.standardFontDataUrl).toBe("/assets/pdfjs-data/9.9.9/standard_fonts/");
    expect(opts.cMapUrl).toBe("/assets/pdfjs-data/9.9.9/cmaps/");
    expect(opts.cMapPacked).toBe(true);
    expect(opts.wasmUrl).toBe("/assets/pdfjs-data/9.9.9/wasm/");
    expect(opts.disableFontFace).toBe(true);
    expect(opts.isEvalSupported).toBe(false);
    // Non-embedded Arial/Times draw with the admin's fonts: the bundled stand-ins have no Hebrew.
    expect(opts.useSystemFonts).toBe(true);
    expect(opts.worker).toBeDefined();
    expect(opts.data).toBeInstanceOf(ArrayBuffer);
  });
});
