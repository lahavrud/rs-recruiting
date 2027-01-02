import "@testing-library/jest-dom";

// Vitest 4.x / jsdom does not automatically expose window.localStorage as a
// bare global on Node's globalThis. Provide a persistent in-memory mock so
// tests can call `localStorage.*` without additional per-file setup.
// Each test file that mutates storage calls `localStorage.clear()` in
// beforeEach to guarantee isolation between cases.
class LocalStorageMock implements Storage {
  private store = new Map<string, string>();
  get length() { return this.store.size; }
  clear() { this.store.clear(); }
  getItem(key: string) { return this.store.get(key) ?? null; }
  setItem(key: string, value: string) { this.store.set(key, value); }
  removeItem(key: string) { this.store.delete(key); }
  key(index: number) { return [...this.store.keys()][index] ?? null; }
}

Object.defineProperty(globalThis, "localStorage", {
  value: new LocalStorageMock(),
  writable: true,
  configurable: true,
});

// JSDOM doesn't implement Element.scrollIntoView — components that call it
// (e.g. focusFirstError) would throw
// on mount. Provide a noop so tests don't have to mock per-file.
// (Guarded: node-environment test files, such as the lint guard tests, have no DOM.)
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = function () {};
}

// Motion animations (route transitions, count roll, row glide) would leave
// exiting elements mounted and make tests timing-dependent. Skip them: state
// changes land instantly, exactly like prefers-reduced-motion.
import { MotionGlobalConfig } from "motion/react";
import { beforeEach } from "vitest";

import { clearApplyDrafts } from "@/utils/applyDraft";
MotionGlobalConfig.skipAnimations = true;

// The apply form keeps a draft in module memory when it unmounts
// (utils/applyDraft), restored on Back to the same history entry. Every test's
// first entry has the same key ("default"), so a draft one test left behind
// would come back in the next: start each test with none.
beforeEach(() => {
  clearApplyDrafts();
});
