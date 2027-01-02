import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { ADMIN_TOKEN, APPLICATION_COUNTS, CANDIDATES, JOB, PERSON, PERSON_APPLICATIONS, PERSON_HISTORY, PERSON_NOTES } from "./adminFixtures";

/**
 * axe over the admin pages a signed-in admin opens first, with the API mocked in the
 * page (see adminFixtures.ts): the home, whose sidebar and stage links name their
 * counts, and the candidates list (search, sort menu, filters, rows with a match line) and one person's page.
 * Then the overlays those pages open (menus, a dialog, the job switcher), checked while open:
 * axe only sees what is on the page, and every serious finding of the 2027-01 admin audit was
 * in one of them.
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const BLOCKING = new Set(["serious", "critical"]);

async function signIn(page: Page): Promise<void> {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route(
    (url) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/"),
    (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/admin/jobs/application-counts") {
        return route.fulfill({ json: APPLICATION_COUNTS });
      }
      if (pathname === "/api/admin/companies/pending/count") return route.fulfill({ json: { count: 1 } });
      if (pathname === "/api/admin/candidates/1/activity") return route.fulfill({ json: PERSON_HISTORY });
      if (pathname === "/api/admin/candidates/1") return route.fulfill({ json: PERSON });
      if (pathname === "/api/admin/applications") return route.fulfill({ json: PERSON_APPLICATIONS });
      if (pathname === "/api/admin/applications/10/notes") return route.fulfill({ json: PERSON_NOTES });
      if (pathname === "/api/admin/candidates/list") return route.fulfill({ json: CANDIDATES });
      if (pathname === "/api/admin/jobs/1") return route.fulfill({ json: JOB });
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
