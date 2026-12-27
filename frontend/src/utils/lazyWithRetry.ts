import { createElement, lazy, useState, type ComponentType } from "react";

const RELOAD_FLAG = "rsr.lazy-reload";
const IDLE_FALLBACK_MS = 1500;

/**
 * Drop-in replacement for `React.lazy` that survives a deploy happening
 * while the SPA is open in the user's tab.
 *
 * Vite produces hashed chunk filenames (DashboardPage-<hash>.js). Each
 * deploy invalidates those hashes — but a browser holding the old SPA in
 * memory still asks for the old filename when navigating to a lazy route,
 * gets a 404, and crashes the navigation with:
 *
 *   TypeError: error loading dynamically imported module
 *
 * Fix: catch chunk-load failures and force a single full reload, which
 * re-fetches index.html and pulls in the new chunk hashes. We gate on a
 * sessionStorage flag so a real (persistent) load failure can't loop
 * forever — the second time we just rethrow.
 */
// Generic over the props so a component that takes some (a lazily loaded dialog) keeps them typed.
export function lazyWithRetry<P extends object>(factory: () => Promise<{ default: ComponentType<P> }>) {
  type T = ComponentType<P>;
  // The module once it has loaded (by a preload or by the lazy path), so a later
  // mount renders it directly instead of suspending.
  let resolved: T | null = null;
  // One fetch in flight, shared by preload and render. A failure clears it, so a
  // failed preload never poisons the real load: the render path fetches again and
  // gets the stale-chunk handling below.
  let inFlight: Promise<{ default: T }> | null = null;
  const load = () => {
    inFlight ??= factory().then(
      (mod) => {
        resolved = mod.default;
        // Successful load — clear any leftover flag from a previous deploy.
        sessionStorage.removeItem(RELOAD_FLAG);
        return mod;
      },
      (err: unknown) => {
        inFlight = null;
        throw err;
      },
    );
    return inFlight;
  };

  const Lazy = lazy(async () => {
    try {
      return await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isChunkLoadError = /dynamically imported module|Failed to fetch dynamically imported|Loading chunk \d+ failed|Importing a module script failed/i.test(
        message,
      );

      if (isChunkLoadError && !sessionStorage.getItem(RELOAD_FLAG)) {
        sessionStorage.setItem(RELOAD_FLAG, "1");
        window.location.reload();
        // Block React's render path until the reload happens — never resolve.
        return await new Promise<{ default: T }>(() => {});
      }

      // Either not a chunk-load error or we've already reloaded once.
      // Re-throw so the user / Sentry can see something is actually broken.
      throw err;
    }
  });

  /**
   * React.lazy suspends on its first render even when the chunk is already
   * here (its promise settles a tick later), which showed the route skeleton
   * for ~300 ms after a preload. A mount that finds the module loaded renders
   * it directly. The choice is fixed per mount (lazy and direct are different
   * element types, so switching would remount the page).
   */
  function Route(props: P) {
    const [Loaded] = useState(() => resolved);
    return createElement((Loaded ?? Lazy) as ComponentType<P>, props);
  }
  // Fetch the chunk ahead of the first render. A failure here is ignored: the render path retries and reports it.
  return Object.assign(Route, { preload: () => void load().catch(() => undefined) });
}

/** Run `preload` of each lazy route once the browser is idle (a short timeout where there is no idle callback). */
export function preloadOnIdle(routes: { preload: () => void }[]): () => void {
  const run = () => routes.forEach((r) => r.preload());
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(run);
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, IDLE_FALLBACK_MS);
  return () => clearTimeout(id);
}

