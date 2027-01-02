import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { ADMIN_TOKEN, APPLICATION_COUNTS, blankPdf, CANDIDATES, JOB, JOB_APPLICATIONS, PERSON, PERSON_APPLICATIONS, PERSON_HISTORY, PERSON_NOTES } from "./adminFixtures";

/**
 * axe over the admin pages a signed-in admin opens first, with the API mocked in the
 * page (see adminFixtures.ts): the home, whose sidebar and stage links name their
 * counts, and the candidates list (search, sort menu, filters, rows with a match line) and one person's page.
 * The job page gets a layout check instead (below): its shell must never scroll.
 * Then the overlays those pages open (menus, a dialog, the job switcher), checked while open:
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
