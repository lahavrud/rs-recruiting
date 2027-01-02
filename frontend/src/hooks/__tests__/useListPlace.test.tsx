/**
 * The kept list place (#1344): restored on a POP to the entry it was left on, at the same address;
 * never on a PUSH; never from a list that hadn't settled; bounded.
 */
import { useCallback } from "react";

import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useSearchParams } from "react-router-dom";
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

/** Calls to `searched`, each answered (or failed) by the test. */
const pending: { q: string; resolve: (page: CursorPage<string>) => void; reject: (err: Error) => void }[] = [];
const searched = vi.fn(
  (q: string) =>
    new Promise<CursorPage<string>>((resolve, reject) => {
      pending.push({ q, resolve, reject });
    }),
);

/** A list of the URL's `?q=`, like the candidates list: a new query is a new fetcher. */
function SearchedList() {
  const q = useSearchParams()[0].get("q") ?? "";
  const fetchQ = useCallback(() => searched(q), [q]);
  const list = useKeptInfiniteList("searched", fetchQ);
  return (
    <>
      <p data-testid="items">{list.items.join(",")}</p>
      <button type="button" onClick={list.reload}>
        reload
      </button>
      <button type="button" onClick={list.markCurrent}>
        current
      </button>
    </>
  );
}

function routerAt(path: string) {
  return createMemoryRouter(
    [
      { path: "/list", element: <List /> },
      { path: "/searched", element: <SearchedList /> },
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
  searched.mockClear();
  pending.length = 0;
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

/** Leave for the person's page, then press Back. */
async function awayAndBack(router: ReturnType<typeof routerAt>) {
  await act(() => router.navigate("/person"));
  await screen.findByText("person");
  pane().scrollTop = 0;
  await act(() => router.navigate(-1));
}

describe("useKeptInfiniteList: no place from a list that hadn't settled", () => {
  it("left while page 1 was loading: Back loads page 1", async () => {
    const router = renderAt("/searched?q=a");
    expect(searched).toHaveBeenCalledTimes(1);
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(2);
    await act(async () => pending[1].resolve({ items: ["a1"], next_cursor: null }));
    expect(items()).toBe("a1");
  });

  it("left after page 1 failed: Back loads page 1 again", async () => {
    const router = renderAt("/searched?q=a");
    await act(async () => pending[0].reject(new Error("500")));
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(2);
    await act(async () => pending[1].resolve({ items: ["a1"], next_cursor: null }));
    expect(items()).toBe("a1");
  });

  it("left while a new filter's page 1 was in flight: Back loads that filter, never the old rows", async () => {
    const router = renderAt("/searched?q=old");
    await act(async () => pending[0].resolve({ items: ["old1", "old2"], next_cursor: null }));
    expect(items()).toBe("old1,old2");
    // The filter changes (the list writes it with replace); its page 1 hasn't landed when a person opens.
    await act(() => router.navigate("/searched?q=new", { replace: true }));
    expect(pending.at(-1)?.q).toBe("new");
    await awayAndBack(router);
    expect(router.state.location.search).toBe("?q=new");
    expect(pending.at(-1)?.q).toBe("new");
    expect(searched).toHaveBeenCalledTimes(3);
    await act(async () => pending[2].resolve({ items: ["new1"], next_cursor: null }));
    expect(items()).toBe("new1");
  });

  it("forgets a place kept earlier for the entry when it is left unsettled", async () => {
    const router = renderAt("/searched?q=a");
    await act(async () => pending[0].resolve({ items: ["a1"], next_cursor: null }));
    pane().scrollTop = MID;
    await awayAndBack(router);
    // Restored, with no request.
    expect(searched).toHaveBeenCalledTimes(1);
    expect(pane().scrollTop).toBe(MID);
    // Page 1 reloads on this same entry (a retry) and is in flight when the person opens again.
    act(() => screen.getByRole("button", { name: "reload" }).click());
    expect(searched).toHaveBeenCalledTimes(2);
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(3);
    expect(pane().scrollTop).toBe(0);
  });
});

describe("useKeptInfiniteList: places reset while the list is on screen (an erase over it)", () => {
  /** Page 1 of `?q=a` landed, scrolled to MID. */
  async function settled() {
    const router = renderAt("/searched?q=a");
    await act(async () => pending[0].resolve({ items: ["a1"], next_cursor: null }));
    pane().scrollTop = MID;
    return router;
  }

  it("keeps no place: the rows on screen are from before the change, so Back loads page 1", async () => {
    const router = await settled();
    act(() => resetListPlaces());
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(2);
    expect(pane().scrollTop).toBe(0);
  });

  it("keeps its place once the list says its rows are current (its own erase applied)", async () => {
    const router = await settled();
    act(() => resetListPlaces());
    act(() => screen.getByRole("button", { name: "current" }).click());
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(1);
    expect(pane().scrollTop).toBe(MID);
  });

  it("keeps no place when its own change follows another reset (a dialog erase, then its own)", async () => {
    const router = await settled();
    act(() => resetListPlaces());
    act(() => resetListPlaces());
    act(() => screen.getByRole("button", { name: "current" }).click());
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(2);
    expect(pane().scrollTop).toBe(0);
  });

  it("keeps its place once page 1 has loaded again after the reset", async () => {
    const router = await settled();
    act(() => resetListPlaces());
    act(() => screen.getByRole("button", { name: "reload" }).click());
    await act(async () => pending[1].resolve({ items: ["a1"], next_cursor: null }));
    pane().scrollTop = MID;
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(2);
    expect(pane().scrollTop).toBe(MID);
  });

  it("keeps no place from a page 1 requested before the reset and landed after it", async () => {
    const router = await settled();
    act(() => screen.getByRole("button", { name: "reload" }).click());
    act(() => resetListPlaces());
    await act(async () => pending[1].resolve({ items: ["a1"], next_cursor: null }));
    await awayAndBack(router);
    expect(searched).toHaveBeenCalledTimes(3);
  });
});

