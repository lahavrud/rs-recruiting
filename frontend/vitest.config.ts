import react from "@vitejs/plugin-react";
import { configDefaults, defineConfig } from "vitest/config";

import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    environmentOptions: {
      jsdom: { url: "http://localhost" },
    },
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // e2e/ is Playwright's (npm run test:a11y), not vitest's.
    exclude: [...configDefaults.exclude, "e2e/**"],
    fileParallelism: false,
    maxWorkers: 1,
  },
});
