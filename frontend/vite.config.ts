/// <reference types="vitest/config" />
import { sentryVitePlugin } from "@sentry/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

import fs from "fs";
import path from "path";

/** Injects Google Tag Manager into index.html at build time. Conditional on
 *  VITE_GTM_ID so dev builds and feature branches don't pollute the prod GTM
 *  container with junk events.
 *
 *  GTM itself loads only with analytics consent, as the privacy policy says
 *  (section 12): at page load if `cookie_consent` already grants it, otherwise
 *  when the banner's choice grants it (`applyGtmConsent` calls
 *  `window.__rsLoadGtm`). Consent Mode v2 defaults stay in front of it. There is
 *  no <noscript> iframe: without script no consent can be given. */
function gtmPlugin(containerId: string): Plugin {
  const consentInit = `<script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){window.dataLayer.push(arguments);}
    (function(){
      var c = null;
      try { c = JSON.parse(localStorage.getItem('cookie_consent')); } catch (e) {}
      var granted = c && c.analytics === true;
      var d = {
        analytics_storage: granted ? 'granted' : 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied'
      };
      gtag('consent', 'default', d);
      // Google Tag Manager, loaded once and only with consent.
      window.__rsLoadGtm = function () {
        if (window.__rsGtmLoaded) return;
        window.__rsGtmLoaded = true;
        (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
        new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
        j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
        'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
        })(window,document,'script','dataLayer','${containerId}');
      };
      if (granted) window.__rsLoadGtm();
    })();
  </script>`;
  const headSnippet = consentInit;
  return {
    name: "gtm-inject",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        // Insert after <meta charset> and the viewport meta, not right after
        // <head>: browsers only sniff an encoding declared in the first 1024
        // bytes, and this snippet is ~1.3 kB. Hebrew page, so it matters.
        const anchor = /<meta\s+name="viewport"[^>]*>/;
        if (!anchor.test(html)) throw new Error("gtm-inject: viewport <meta> not found in index.html");
        return html.replace(anchor, (m) => `${m}\n    ${headSnippet}`);
      },
    },
  };
}

/** Serves pdf.js's data files (the 14 standard fonts, the predefined CMaps, the wasm image decoders and their JS fallbacks) from
 *  `/assets/pdfjs-data/<version>/`: dev middleware from node_modules, and emitted
 *  into the build. They are fetched by pdf.js on demand, only for a PDF that needs
 *  them (non-embedded fonts, CJK/CID encodings), so nothing here is in a page chunk
 *  and no CSP change is needed (same origin, plain fetches). */
function pdfjsDataPlugin(): Plugin {
  const root = path.resolve(__dirname, "node_modules/pdfjs-dist");
  const version = (JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as { version: string }).version;
  const prefix = `assets/pdfjs-data/${version}/`;
  const dirs = ["standard_fonts", "cmaps", "wasm"];
  const types: Record<string, string> = { ".js": "text/javascript", ".wasm": "application/wasm" };
  return {
    name: "pdfjs-data",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]);
        if (!url.startsWith(`/${prefix}`)) return next();
        const rel = url.slice(`/${prefix}`.length);
        const file = path.join(root, rel);
        // Only the listed folders, exactly what the build emits.
        if (!dirs.some((d) => file.startsWith(path.join(root, d) + path.sep)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
        res.setHeader("content-type", types[path.extname(file)] ?? "application/octet-stream");
        fs.createReadStream(file).pipe(res);
      });
    },
    generateBundle() {
      for (const dir of dirs) {
        for (const name of fs.readdirSync(path.join(root, dir))) {
          this.emitFile({ type: "asset", fileName: `${prefix}${dir}/${name}`, source: fs.readFileSync(path.join(root, dir, name)) });
        }
      }
    },
  };
}

export default defineConfig({
  build: {
    sourcemap: "hidden",
    // Cap-warning at 600KB after the split; the remaining "vendor" bundle
    // bumps near it but doesn't really exceed it once gzipped.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // Split rarely-changing third-party code into separate chunks so the
        // browser cache survives our app deploys. Each visitor downloads
        // React/Router/etc. once and reuses it across releases.
        manualChunks: (id: string) => {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/]@sentry[\\/]/.test(id)) return "vendor-sentry";
          if (/[\\/]@radix-ui[\\/]/.test(id)) return "vendor-radix";
          if (/[\\/](i18next|react-i18next)[\\/]/.test(id)) return "vendor-i18n";
          if (/[\\/](react|react-dom|react-router|react-router-dom|react-helmet-async|scheduler)[\\/]/.test(id)) {
            return "vendor-react";
          }
          return undefined;
        },
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
    pdfjsDataPlugin(),
    ...(process.env.VITE_GTM_ID ? [gtmPlugin(process.env.VITE_GTM_ID)] : []),
    ...(process.env.SENTRY_AUTH_TOKEN
      ? [
          sentryVitePlugin({
            org: "rs-recruiting",
            project: "rs-recruiting-frontend",
            authToken: process.env.SENTRY_AUTH_TOKEN,
            release: { name: process.env.VITE_RELEASE },
            sourcemaps: { filesToDeleteAfterUpload: ["./dist/**/*.map"] },
            // Default is to throw, failing the build. The prod frontend build
            // runs after web + worker have rolled, so a bad token would leave
            // a half-shipped release. Warn instead; the S3 sync excludes *.map
            // so a skipped upload never publishes maps.
            errorHandler: (err) => {
              console.warn(`[sentry] sourcemap upload failed: ${err.message}`);
            },
          }),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    port: 3000,
    proxy: {
      "/auth": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
      "/health": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
      "/robots.txt": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
      "/sitemap.xml": {
        target: "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});
