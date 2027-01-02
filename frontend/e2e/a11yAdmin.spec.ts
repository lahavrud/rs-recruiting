import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { ADMIN_TOKEN, APPLICATION_COUNTS, blankPdf, CANDIDATES, CLOSED_JOB, JOB, JOB_APPLICATIONS, longCandidatesPage, PERSON, PERSON_APPLICATIONS, PERSON_HISTORY, PERSON_NOTES } from "./adminFixtures";

/**
 * axe over the admin pages a signed-in admin opens first, with the API mocked in the
 * page (see adminFixtures.ts): the home, whose sidebar and stage links name their
 * counts, and the candidates list (search, sort menu, filters, rows with a match line) and one person's page.
 * The job page gets a layout check instead (below): its shell must never scroll.
 * Then the overlays those pages open (menus, two dialogs, the job switcher), checked while open:
 * axe only sees what is on the page, and every serious finding of the 2027-01 admin audit was
 * in one of them.
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const BLOCKING = new Set(["serious", "critical"]);
/** Ten wheel ticks of 1000px: far more than the desk can scroll. */
const WHEEL_TICKS = 10;
const WHEEL_PX = 1000;

async function signIn(page: Page): Promise<void> {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route(
    (url) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/"),
    (route) => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === "/api/admin/jobs/application-counts") {
        return route.fulfill({ json: APPLICATION_COUNTS });
      }
      if (pathname === "/api/admin/companies/pending/count") return route.fulfill({ json: { count: 1 } });
      if (pathname === "/api/admin/candidates/1/activity") return route.fulfill({ json: PERSON_HISTORY });
      if (pathname === "/api/admin/candidates/1") return route.fulfill({ json: PERSON });
      if (pathname === "/api/admin/jobs/1") return route.fulfill({ json: JOB });
      if (pathname === "/api/admin/applications" && searchParams.get("job_id") === "1") return route.fulfill({ json: JOB_APPLICATIONS });
      if (/^\/api\/admin\/applications\/[12]\/notes$/.test(pathname)) return route.fulfill({ json: [] });
      if (/^\/api\/resumes\/candidate[12]\.pdf$/.test(pathname)) return route.fulfill({ contentType: "application/pdf", body: blankPdf() });
      if (pathname === "/api/admin/applications") return route.fulfill({ json: PERSON_APPLICATIONS });
      if (pathname === "/api/admin/applications/10/notes") return route.fulfill({ json: PERSON_NOTES });
      if (pathname === "/api/admin/candidates/list") return route.fulfill({ json: CANDIDATES });
      // Anything else isn't on these pages: answer empty rather than 401, which would sign out.
      return route.fulfill({ status: 404, json: { detail: "not_found" } });
    },
  );
  await page.addInitScript((token) => {
    localStorage.setItem("access_token", token);
    localStorage.setItem("cookie_consent", JSON.stringify({ analytics: false }));
  }, ADMIN_TOKEN);
}

for (const path of ["/admin", "/admin/candidates", "/admin/candidates?q=אחזקה&cv=1&sort=name", "/admin/candidates/1"]) {
  test(`${path} (signed-in admin) has no serious or critical axe violations`, async ({ page }) => {
    await signIn(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // The admin page itself, not a redirect to /login or the MFA setup.
    await expect(page).toHaveURL(new RegExp(`${path.split("?")[0]}(\\?.*)?$`));
    await expect(page.locator("html")).toHaveAttribute("data-theme", "admin");
    expect(await blockingViolations(page)).toEqual([]);
  });
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return violations
    .filter((v) => BLOCKING.has(v.impact ?? ""))
    .map((v) => ({ rule: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));
}

/**
 * Each overlay opened the way an admin opens it. The menus guard the DropdownMenu primitive
 * (a modal menu hid #root while focusable: `aria-hidden-focus`); the dialog and the switcher
 * guard copper text on a raised surface and on a row under the pointer's hover wash.
 */
const OVERLAYS: { name: string; path: string; open: (page: Page) => Promise<void>; role: "menu" | "dialog" }[] = [
  {
    name: "a candidate row's menu",
    path: "/admin/candidates",
    role: "menu",
    open: (page) => page.getByRole("button", { name: /^פעולות נוספות: / }).first().click(),
  },
  {
    name: "the candidates sort menu",
    path: "/admin/candidates",
    role: "menu",
    open: (page) => page.getByRole("button", { name: /^מיון: / }).click(),
  },
  {
    name: "the create company dialog",
    path: "/admin/companies",
    role: "dialog",
    open: (page) => page.getByRole("button", { name: "חברה חדשה", exact: true }).click(),
  },
  {
    name: "the invite company dialog",
    path: "/admin/companies",
    role: "dialog",
    open: (page) => page.getByRole("button", { name: "הזמנת חברה", exact: true }).click(),
  },
  {
    name: "the job switcher, with a job under the pointer",
    path: "/admin/jobs/1",
    role: "dialog",
    open: async (page) => {
      await page.getByRole("button", { name: /החלפת משרה/ }).click();
      await page.getByRole("dialog").getByRole("link").first().hover();
    },
  },
];

for (const { name, path, open, role } of OVERLAYS) {
  test(`${name} (open) has no serious or critical axe violations`, async ({ page }) => {
    await signIn(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await open(page);
    await expect(page.getByRole(role)).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });
}

/**
 * The job page is a split pane: the shell is viewport-tall and only its own panes scroll. An
 * absolutely positioned element (`sr-only`) with no positioned ancestor inside the desk used to
 * be placed against the viewport, far down the candidate's page, and stretch the document: the
 * wheel on the desk then scrolled the whole shell away (the admin audit, 2027-01). Candidate 1
 * has no notes, so the notes heading is such an element. Layout only exists in a real browser,
 * so this guard lives here and not in vitest (jsdom).
 */
test("/admin/jobs/1: scrolling the desk never scrolls the document", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the desk is a pane beside the stages only from the wide breakpoint up");
  await signIn(page);
  await page.goto("/admin/jobs/1?candidate=1");
  await page.waitForLoadState("networkidle");
  const desk = page.locator('[class*="@container/desk"]');
  await expect(desk.getByRole("heading", { name: "דנה לוי" })).toBeVisible();
  // How far the document reaches past the viewport, and how far it is scrolled: both stay 0.
  const shell = () => page.locator("html").evaluate((html) => ({ overflow: html.scrollHeight - html.clientHeight, scrollY: html.scrollTop }));
  expect(await shell()).toEqual({ overflow: 0, scrollY: 0 });
  const box = (await desk.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // Far past the desk's end: the wheel chains to the document once the desk has nowhere left to go.
  for (let i = 0; i < WHEEL_TICKS; i++) await page.mouse.wheel(0, WHEEL_PX);
  await expect.poll(() => desk.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await shell()).toEqual({ overflow: 0, scrollY: 0 });
});

/**
 * The same rule one level up, on the plain admin pages, where the shell's <main> is the pane that
 * scrolls. <main> is `relative`, the containing block of anything absolute inside it. Without it,
 * the candidates list's `sr-only` heading and result count were placed against the viewport: once
 * they sat below the fold, they stretched the document and the wheel scrolled the header and
 * the nav away. At 900 tall they sit inside the first screen, so the check runs in a short window
 * (a phone held sideways, a small laptop), where they don't, and where both pages scroll.
 */
const SHORT_WINDOW_PX = 320;

for (const path of ["/admin/candidates", "/admin/candidates/1"]) {
  test(`${path}: scrolling the page never scrolls the document`, async ({ page }) => {
    await page.setViewportSize({ width: page.viewportSize()!.width, height: SHORT_WINDOW_PX });
    await signIn(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const shell = () => page.locator("html").evaluate((html) => ({ overflow: html.scrollHeight - html.clientHeight, scrollY: html.scrollTop }));
    expect(await shell()).toEqual({ overflow: 0, scrollY: 0 });
    const main = page.locator("main");
    const box = (await main.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < WHEEL_TICKS; i++) await page.mouse.wheel(0, WHEEL_PX);
    await expect.poll(() => main.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await shell()).toEqual({ overflow: 0, scrollY: 0 });
  });
}

/**
 * The rule itself, independent of the window and the data: every absolutely positioned element
 * inside <main> has its containing block inside <main> (or <main> itself). Its nearest ancestor
 * that is positioned, transformed, filtered or contained is that block; an element with none
 * inside <main> is placed against the viewport, wherever it sits today.
 */
const PAGE_READY_MS = 15_000;

for (const path of ["/admin", "/admin/candidates", "/admin/candidates/1", "/admin/companies", "/admin/jobs/1?candidate=1"]) {
  test(`${path}: <main> is the containing block of everything absolute inside it`, async ({ page }) => {
    await signIn(page);
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    // The first visit to a lazy route compiles it on a cold dev server.
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached({ timeout: PAGE_READY_MS });
    const escaped = await page.locator("main").evaluate((main) => {
      // This file is typed without the DOM lib, so the page's own getComputedStyle.
      const view = main.ownerDocument.defaultView!;
      const style = view.getComputedStyle.bind(view);
      const makesContainingBlock = (el: Parameters<typeof style>[0]) => {
        const s = style(el);
        return s.position !== "static" || s.transform !== "none" || s.filter !== "none" || /layout|paint|strict|content/.test(s.contain) || s.willChange.includes("transform");
      };
      const out: string[] = [];
      for (const el of main.querySelectorAll("*")) {
        if (style(el).position !== "absolute") continue;
        let block = el.parentElement;
        while (block && block !== main && !makesContainingBlock(block)) block = block.parentElement;
        if (block !== main || makesContainingBlock(main)) continue;
        out.push(`${el.tagName.toLowerCase()}.${String(el.className)} "${(el.textContent ?? "").trim()}"`);
      }
      return out;
    });
    expect(escaped).toEqual([]);
  });
}

/**
 * Back from a person's page returns the candidates list to the same place (#1344): the rows it
 * had loaded (page 3 and on, not page 1) at the same offset in <main>, with no request and no
 * frame at another offset on the way; the page's own back link does the same. A new visit from
 * the nav starts at the top with page 1.
 */
const ROW_TO_OPEN = 60;

test("Back from a person returns the candidates list to the same rows at the same place", async ({ page }) => {
  await signIn(page);
  let listRequests = 0;
  await page.route(
    (url) => url.pathname === "/api/admin/candidates/list",
    (route) => {
      listRequests += 1;
      return route.fulfill({ json: longCandidatesPage(new URL(route.request().url()).searchParams.get("cursor")) });
    },
  );
  await page.route(
    (url) => /^\/api\/admin\/candidates\/\d+(\/activity)?$/.test(url.pathname),
    (route) => route.fulfill({ json: route.request().url().endsWith("/activity") ? PERSON_HISTORY : PERSON }),
  );
  await page.goto("/admin/candidates");
  const main = page.locator("main");
  const rows = main.locator("ul > li").filter({ has: page.locator("a[href^='/admin/candidates/']") });
  await expect(rows.first()).toBeVisible({ timeout: PAGE_READY_MS });
  // Page down until row 60 is loaded (page 3), then put it at the top of the pane.
  await expect(async () => {
    await main.evaluate((m) => m.scrollTo(0, m.scrollHeight));
    expect(await rows.count()).toBeGreaterThan(ROW_TO_OPEN);
  }).toPass();
  await rows.nth(ROW_TO_OPEN - 1).evaluate((li) => li.scrollIntoView({ block: "start" }));
  const place = async () => ({ rows: await rows.count(), scrollTop: Math.round(await main.evaluate((m) => m.scrollTop)) });
  const left = await place();
  expect(left.scrollTop).toBeGreaterThan(0);

  const open = async () => {
    await rows.nth(ROW_TO_OPEN).locator("a[href^='/admin/candidates/']").first().click();
    await expect(page.getByRole("link", { name: "חזרה למועמדים" })).toBeVisible();
    // The person's page opens at the top (its own <main>).
    expect(await main.evaluate((m) => m.scrollTop)).toBe(0);
    listRequests = 0;
    // Every frame from here on: where the list sits while it comes back. A string: this file is
    // typed without the DOM lib. Only frames that show the list count (the old page can still be
    // up for a frame after the URL changes).
    await page.evaluate(`(() => {
      window.offsets = [];
      const tick = () => {
        const m = document.querySelector("main");
        if (m && m.querySelector("ul > li a[href^='/admin/candidates/']")) window.offsets.push(Math.round(m.scrollTop));
        if (window.offsets.length < 30) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    })()`);
  };
  const offsets = () => page.evaluate<number[]>("[...new Set(window.offsets)]");

  await open();
  await page.goBack();
  await expect.poll(place).toEqual(left);
  await expect.poll(offsets).toEqual([left.scrollTop]);
  expect(listRequests).toBe(0);

  await open();
  await page.getByRole("link", { name: "חזרה למועמדים" }).click();
  await expect.poll(place).toEqual(left);
  await expect.poll(offsets).toEqual([left.scrollTop]);
  expect(listRequests).toBe(0);

  // A new visit from the nav (from the person's page): page 1, at the top.
  await open();
  const menu = page.getByRole("button", { name: "תפריט ניווט" });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation").getByRole("link", { name: /מועמדים/ }).first().click();
  await expect.poll(place).toEqual({ rows: 20, scrollTop: 0 });
});

/**
 * The create company dialog keeps its actions in a sticky footer, so the line a failed create
 * focuses under the form must stop above the footer, not behind it (where a sighted user saw
 * nothing change). The create answers 500: a failure that belongs to no field. The sizes are those where the line fell behind the footer (and two where it didn't).
 */
const FAILED_CREATE_SIZES = [
  { width: 400, height: 900 },
  { width: 400, height: 700 },
  { width: 1440, height: 900 },
  { width: 1440, height: 700 },
];

test("a failed create's focused line is in view above the dialog's sticky footer", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "it sets each size itself");
  await signIn(page);
  // Registered after signIn's handler, so it is asked first; anything else falls through to it.
  await page.route("**/api/admin/companies", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 500, json: { detail: "internal_error" } }) : route.fallback(),
  );
  for (const size of FAILED_CREATE_SIZES) {
    await page.setViewportSize(size);
    await page.goto("/admin/companies");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "חברה חדשה", exact: true }).click();
    const form = page.getByRole("dialog", { name: "יצירת חברה חדשה" });
    const fields: [string, string][] = [
      ["שם החברה", "אופק שירותים"],
      ["ח.פ", "512345678"],
      ["כתובת", "הרכבת 5, תל אביב"],
      ["דוא״ל לאיש קשר", "hr@ofek.co.il"],
      ["שם פרטי", "עידו"],
      ["שם משפחה", "ברק"],
      ["טלפון נייד", "0541234567"],
    ];
    for (const [label, value] of fields) await form.getByLabel(label, { exact: true }).fill(value);
    await form.getByRole("button", { name: "יצירת חברה" }).click();
    await page.getByRole("dialog", { name: "יצירת חברה" }).getByRole("button", { name: "יצירת חברה" }).click();
    const alert = page.getByRole("alert").filter({ hasText: "יצירת החברה נכשלה" });
    await expect(alert).toBeFocused();
    // What is drawn at the line's centre is the line itself, not the footer over it.
    await expect
      .poll(() =>
        alert.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(el.ownerDocument.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
        { message: `${size.width}x${size.height}` },
      )
      .toBe(true);
  }
});

/**
 * An outside press on an open menu only closes it, as a modal menu's did: it never acts on what it
 * lands on. The menus are non-modal (a modal one hid #root, see above), and a row menu at 1440
 * covers most of the next row's approve button, so a click beside the menu approved a company.
 * The filter toggle stands in for any button: the press must leave it off, close the menu and
 * give focus back to the trigger, and the next press must work again.
 */
async function openRowMenuThenPressOutside(page: Page, press: (toggle: ReturnType<Page["getByRole"]>) => Promise<void>) {
  await signIn(page);
  await page.goto("/admin/candidates");
  await page.waitForLoadState("networkidle");
  const trigger = page.getByRole("button", { name: /^פעולות נוספות: / }).first();
  const toggle = page.getByRole("button", { name: "יש קורות חיים", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await trigger.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await press(toggle);
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(page).not.toHaveURL(/cv=1/);
  await expect(trigger).toBeFocused();
  // Only that one press is swallowed.
  await press(toggle);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
}

test("a mouse press outside an open menu closes it and does not press what it lands on", async ({ page }) => {
  await openRowMenuThenPressOutside(page, (toggle) => toggle.click());
});

test("a right-click outside an open menu closes it and leaves the next virtual click working", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin/candidates");
  await page.waitForLoadState("networkidle");
  const toggle = page.getByRole("button", { name: "יש קורות חיים", exact: true });
  await page.getByRole("button", { name: /^פעולות נוספות: / }).first().click();
  await expect(page.getByRole("menu")).toBeVisible();
  await toggle.click({ button: "right" });
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  // A right press makes no click: nothing may stay armed to swallow a screen reader's click.
  await toggle.dispatchEvent("click");
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

test.describe("touch", () => {
  test.use({ hasTouch: true });
  test("a tap outside an open menu closes it and does not press what it lands on", async ({ page }) => {
    await openRowMenuThenPressOutside(page, (toggle) => toggle.tap());
  });
});

/**
 * A closed job's page: the bar that says it is closed, with "פרסום מחדש" when it was on the site
 * when it closed, and (desktop) the job's details on the desk. Its own routes, over signIn's.
 */
for (const canRepublish of [true, false]) {
  test(`a closed job's page (${canRepublish ? "republishable" : "never live"}) has no serious or critical axe violations`, async ({ page }, info) => {
    await signIn(page);
    await page.route(
      (url) => url.pathname === "/api/admin/jobs/3" || (url.pathname === "/api/admin/applications" && url.searchParams.get("job_id") === "3"),
      (route) =>
        route.fulfill({
          json: new URL(route.request().url()).pathname.endsWith("/3")
            ? { ...CLOSED_JOB, can_republish: canRepublish }
            : { items: [], next_cursor: null },
        }),
    );
    await page.goto("/admin/jobs/3");
    await page.waitForLoadState("networkidle");
    const bar = page.getByRole("region", { name: "המשרה סגורה" });
    await expect(bar).toBeVisible();
    await expect(bar.getByRole("button", { name: "פרסום מחדש" })).toHaveCount(canRepublish ? 1 : 0);
    if (info.project.name === "desktop") await expect(page.getByRole("article", { name: "פרטי המשרה" })).toBeVisible();
    expect(await blockingViolations(page)).toEqual([]);
  });
}
