import { afterEach, describe, expect, it, vi } from "vitest";

import { lazyWithRetry, preloadOnIdle } from "../lazyWithRetry";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("preloading lazy routes on idle", () => {
  it("fetches each chunk once the browser is idle, not before", () => {
    const loaders = [vi.fn(() => Promise.resolve({ default: () => null })), vi.fn(() => Promise.resolve({ default: () => null }))];
    const routes = loaders.map((l) => lazyWithRetry(l));
    let idle: (() => void) | undefined;
    vi.stubGlobal("requestIdleCallback", (cb: () => void) => {
      idle = cb;
      return 1;
    });
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    preloadOnIdle(routes);
    expect(loaders[0]).not.toHaveBeenCalled();
    idle?.();
    expect(loaders[0]).toHaveBeenCalledTimes(1);
    expect(loaders[1]).toHaveBeenCalledTimes(1);
  });

  it("falls back to a timer without requestIdleCallback, and cancels on cleanup", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestIdleCallback", undefined);
    const loader = vi.fn(() => Promise.resolve({ default: () => null }));
    const stop = preloadOnIdle([lazyWithRetry(loader)]);
    stop();
    vi.advanceTimersByTime(5000);
    expect(loader).not.toHaveBeenCalled();
    preloadOnIdle([lazyWithRetry(loader)]);
    vi.advanceTimersByTime(5000);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("swallows a failed preload", async () => {
    const route = lazyWithRetry(() => Promise.reject(new Error("offline")));
    expect(() => route.preload()).not.toThrow();
    await Promise.resolve();
  });
});
