import { createElement, Suspense } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lazyWithRetry, preloadOnIdle } from "../lazyWithRetry";

/** Let settled promises run their callbacks. */
const flush = () => new Promise((r) => setTimeout(r, 0));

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

describe("rendering a preloaded route", () => {
  it("renders at once, with no fallback, once the chunk has loaded", async () => {
    const route = lazyWithRetry(() => Promise.resolve({ default: () => createElement("p", null, "page") }));
    route.preload();
    await flush();
    render(createElement(Suspense, { fallback: createElement("p", null, "skeleton") }, createElement(route)));
    // Synchronously on the first commit: a suspended lazy would show the fallback here.
    expect(screen.getByText("page")).toBeInTheDocument();
    expect(screen.queryByText("skeleton")).toBeNull();
  });

  it("still suspends into the fallback when nothing was preloaded", async () => {
    const route = lazyWithRetry(() => Promise.resolve({ default: () => createElement("p", null, "page") }));
    render(createElement(Suspense, { fallback: createElement("p", null, "skeleton") }, createElement(route)));
    expect(screen.getByText("skeleton")).toBeInTheDocument();
    expect(await screen.findByText("page")).toBeInTheDocument();
  });

  it("fetches again after a failed preload, so the failure never sticks", async () => {
    const loader = vi
      .fn<() => Promise<{ default: () => ReturnType<typeof createElement> }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ default: () => createElement("p", null, "page") });
    const route = lazyWithRetry(loader);
    route.preload();
    await flush();
    render(createElement(Suspense, { fallback: createElement("p", null, "skeleton") }, createElement(route)));
    expect(await screen.findByText("page")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("shares one fetch between a preload and the render", async () => {
    const loader = vi.fn(() => Promise.resolve({ default: () => createElement("p", null, "page") }));
    const route = lazyWithRetry(loader);
    route.preload();
    render(createElement(Suspense, { fallback: null }, createElement(route)));
    expect(await screen.findByText("page")).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(1);
  });
});
