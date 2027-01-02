/**
 * The kept list place (#1344): restored on a POP to the entry it was left on, at the same address;
 * never on a PUSH; bounded.
 */
import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CursorPage } from "@/hooks/useInfiniteList";
import { MAX_PLACES, resetListPlaces, useKeptInfiniteList } from "@/hooks/useListPlace";

class IntersectionObserverStub {
  observe() {}
  disconnect() {}
  unobserve() {}
  takeRecords() {
    return [];
  }
}

const fetcher = vi.fn(
  (): Promise<CursorPage<string>> => Promise.resolve({ items: ["fresh"], next_cursor: null }),
);

function List({ scope = "a" }: { scope?: string }) {
  const list = useKeptInfiniteList(scope, fetcher);
  return <p data-testid="items">{list.items.join(",")}</p>;
}

function routerAt(path: string) {
  return createMemoryRouter(
    [
      { path: "/list", element: <List /> },
      { path: "/other", element: <List scope="b" /> },
      { path: "/person", element: <p>person</p> },
    ],
    { initialEntries: [path] },
  );
}

/** The app's scroll pane, outside the routes (the shell's <main>). */
function renderAt(path: string) {
  const router = routerAt(path);
  render(
    <main id="main-content">
      <RouterProvider router={router} />
    </main>,
  );
  return router;
}

/** Offsets the pane is left at. */
const FAR = 480;
const NEAR = 120;
const MID = 300;

const pane = () => document.getElementById("main-content")!;
const items = () => screen.getByTestId("items").textContent;

/** The list has loaded; it is scrolled to `scrollTop` and left for another page. */
async function leaveAt(router: ReturnType<typeof routerAt>, scrollTop: number) {
  await screen.findByText("fresh");
  pane().scrollTop = scrollTop;
  await act(() => router.navigate("/person"));
  pane().scrollTop = 0;
  fetcher.mockClear();
}

beforeEach(() => {
  vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);
  resetListPlaces();
  fetcher.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("useKeptInfiniteList", () => {
  it("restores the rows and the offset on Back, with no request", async () => {
    const router = renderAt("/list?q=x");
    await leaveAt(router, FAR);
    await act(() => router.navigate(-1));
    expect(items()).toBe("fresh");
    expect(pane().scrollTop).toBe(FAR);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("restores on Forward too (any POP to the entry)", async () => {
    const router = renderAt("/person");
    await act(() => router.navigate("/list"));
    await leaveAt(router, NEAR);
    await act(() => router.navigate(-1));
    await act(() => router.navigate(-1));
    await screen.findByText("person");
    await act(() => router.navigate(1));
    expect(pane().scrollTop).toBe(NEAR);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("never restores on a new visit (PUSH), even to the same address", async () => {
    const router = renderAt("/list");
    await leaveAt(router, FAR);
    await act(() => router.navigate("/list"));
    await screen.findByText("fresh");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(pane().scrollTop).toBe(0);
  });

  it("keeps each list's place apart (by scope)", async () => {
    const router = renderAt("/other");
    await leaveAt(router, MID);
    await act(() => router.navigate(-1));
    expect(pane().scrollTop).toBe(MID);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("forgets places once reset", async () => {
    const router = renderAt("/list");
    await leaveAt(router, FAR);
    resetListPlaces();
    await act(() => router.navigate(-1));
    await screen.findByText("fresh");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(pane().scrollTop).toBe(0);
  });

  it(`keeps at most ${MAX_PLACES} places, dropping the oldest`, async () => {
    const router = renderAt("/list");
    await leaveAt(router, FAR);
    // MAX_PLACES more visits to the list, each left: the first entry's place is the oldest.
    for (let i = 0; i < MAX_PLACES; i++) {
      await act(() => router.navigate("/list"));
      await screen.findByText("fresh");
      await act(() => router.navigate("/person"));
    }
    fetcher.mockClear();
    await act(() => router.navigate(-(2 * MAX_PLACES + 1)));
    await screen.findByText("fresh");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
