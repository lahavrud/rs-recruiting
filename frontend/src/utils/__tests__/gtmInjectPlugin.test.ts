/**
 * The gtm-inject Vite plugin must keep <meta charset> (and viewport) ahead of its
 * ~1.3 kB inline script: browsers only sniff an encoding declared in the first
 * 1024 bytes (audit finding 11). Runs the plugin's transform on the real index.html.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Plugin } from "vite";

import fs from "fs";
import path from "path";


const SNIFF_BYTES = 1024;

async function transform(): Promise<string> {
  vi.stubEnv("VITE_GTM_ID", "GTM-TEST");
  // The config reads VITE_GTM_ID at import time.
  const mod = await import("../../../vite.config");
  const plugins = (mod.default.plugins ?? []).flat() as Plugin[];
  const gtm = plugins.find((p) => p.name === "gtm-inject");
  expect(gtm).toBeDefined();
  const hook = gtm!.transformIndexHtml as { handler: (html: string) => string };
  const html = fs.readFileSync(path.resolve(__dirname, "../../../index.html"), "utf8");
  return hook.handler(html);
}

describe("gtm-inject plugin", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("keeps meta charset and viewport first, before the inline GTM script", async () => {
    const out = await transform();
    const charset = out.indexOf("<meta charset");
    const viewport = out.indexOf('<meta name="viewport"');
    const script = out.indexOf("<script>");
    expect(charset).toBeGreaterThan(-1);
    expect(script).toBeGreaterThan(-1);
    expect(charset).toBeLessThan(viewport);
    expect(viewport).toBeLessThan(script);
    expect(Buffer.byteLength(out.slice(0, out.indexOf("/>", charset) + 2))).toBeLessThanOrEqual(SNIFF_BYTES);
    expect(out).toContain("GTM-TEST");
  });
});
