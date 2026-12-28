/**
 * PR #1260 review: <body> pads its end by --cookie-sheet-h while the phone
 * cookie sheet is open. A shell sized to the viewport (h-screen, h-dvh) then
 * made the document scroll by the sheet's height, on top of the signed-in
 * <main>'s own scroll, with <main>'s end under the sheet. The shells leave
 * the sheet out of their height. In Chromium at 400x860 with the sheet open:
 * the document's scrollHeight equals innerHeight on /contact and on the
 * candidate pages, and <main> ends at the sheet's top.
 */
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import AppShell from "@/components/layout/AppShell";

const { auth } = vi.hoisted(() => ({
  auth: { current: { isAuthenticated: false, user: null as null | { role: string; email: string } } },
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    ...auth.current,
    isInitializing: false,
    isLoggingOut: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

function shellRoot(path: string, isSignedIn: boolean) {
  auth.current = isSignedIn
    ? { isAuthenticated: true, user: { role: "CANDIDATE", email: "dana@example.com" } }
    : { isAuthenticated: false, user: null };
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell>
        <p>page body</p>
      </AppShell>
    </MemoryRouter>,
  );
  const main = container.querySelector("main");
  expect(main).not.toBeNull();
  let root = main as HTMLElement;
  while (root.parentElement && root.parentElement !== container) root = root.parentElement;
  return root.className.split(/\s+/);
}

describe("shell height while the phone cookie sheet is open", () => {
  it.each([
    ["the signed-in shell", "/candidate/applications", true, "h-[calc(100vh-var(--cookie-sheet-h,0px))]"],
    ["a single-screen public page (grows when it does not fit)", "/contact", false, "min-h-[calc(100dvh-var(--cookie-sheet-h,0px))]"],
    ["the public shell", "/jobs", false, "min-h-[calc(100vh-var(--cookie-sheet-h,0px))]"],
  ])("%s leaves the sheet out of its height", (_shell, path, isSignedIn, height) => {
    const classes = shellRoot(path, isSignedIn);
    expect(classes).toContain(height);
    expect(classes).not.toContain("h-screen");
    expect(classes).not.toContain("h-dvh");
    expect(classes).not.toContain("min-h-screen");
  });
});
