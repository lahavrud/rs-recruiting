import { defineConfig } from "@playwright/test";

/**
 * The accessibility smoke (e2e/a11y.spec.ts): axe over the public pages, against the
 * Vite dev server with the API mocked in the page, so it needs no backend or database.
 * `npm run test:a11y`. Locally, PLAYWRIGHT_CHROMIUM_PATH points at a Chromium you already
 * have instead of the one `npx playwright install chromium` downloads.
 *
 * The server is never reused: several worktrees run this spec, and reusing a server
 * already on the port would test another checkout's code. A busy port fails the run;
 * pick another with A11Y_PORT.
 */
const PORT = Number(process.env.A11Y_PORT) || 4179;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry in CI for an infrastructure hiccup (a slow page load), never for a finding:
  // an axe violation fails both attempts.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 1,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "he-IL",
    // The reveal animations fade text in; axe would measure it mid-fade.
    reducedMotion: "reduce",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    },
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { viewport: { width: 400, height: 900 } } },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
