import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

import { PUBLIC_JOBS } from "./publicJobs";

/**
 * WCAG 2.0 AA is the legal bar in Israel (IS 5568). This fails on any serious or
 * critical axe violation on the public pages, at desktop and phone width. The signed-in
 * pages need a backend and are audited by hand (reviews/a11y-audit.md).
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const BLOCKING = new Set(["serious", "critical"]);
const JOB = PUBLIC_JOBS[0];
/** Enough of axe's failure summary to name the colours and the ratio. */
const SUMMARY_CHARS = 300;

const HUB = "nihul-veachzakat-mivnim";
const HUB_BODY = {
  slug: HUB,
  name: "אחזקה ותפעול נכסים",
  h1: "דרושים באחזקת מבנים ותפעול נכסים",
  intro: "משרות באחזקת מבנים ותפעול נכסים. אנחנו מגייסים לתפקידים האלה בליווי אישי.",
  seo_title: "דרושים מנהל אחזקה | RS Recruiting",
  seo_description: "משרות אחזקת מבנים.",
  article_slugs: ["mah-ze-nihul-mabnim"],
  jobs: PUBLIC_JOBS,
};

const PAGES = [
  "/",
  "/about",
  "/jobs",
  `/jobs/${JOB.id}`,
  `/jobs/category/${HUB}`,
  `/jobs/${JOB.id}/apply`,
  "/articles",
  "/articles/mah-ze-nihul-mabnim",
  "/contact",
  "/login",
  "/register-candidate",
  "/forgot-password",
  "/privacy-policy",
  "/terms",
  "/accessibility",
  // The status emails' unsubscribe link: loading it sends nothing, so it needs no mock.
  "/unsubscribe?token=1.SAMPLE-TOKEN",
  "/no-such-page",
];

/**
 * The two public endpoints answer from the fixture; anything else is a 401, as for a visitor.
 * Web fonts are not fetched: contrast doesn't depend on them, and an external host would
 * hold up every page's load event inside a required CI gate.
 */
async function mockApi(page: Page): Promise<void> {
  await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  await page.route(
    (url) => url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/"),
    async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/api/public/jobs") {
        return route.fulfill({ json: { items: PUBLIC_JOBS, next_cursor: null } });
      }
      if (pathname === "/api/public/job-categories") {
        const { slug, name } = HUB_BODY;
        return route.fulfill({ json: [{ slug, name, job_count: PUBLIC_JOBS.length }] });
      }
      if (pathname === `/api/public/job-categories/${HUB}`) {
        return route.fulfill({ json: HUB_BODY });
      }
      const one = /^\/api\/public\/jobs\/(\d+)$/.exec(pathname);
      const job = one && PUBLIC_JOBS.find((j) => j.id === Number(one[1]));
      if (job) return route.fulfill({ json: job });
      return route.fulfill({ status: 401, json: { detail: "not_authenticated" } });
    },
  );
}

async function blockingViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  return violations
    .filter((v) => BLOCKING.has(v.impact ?? ""))
    .map((v) => ({
      rule: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) =>
        `${n.target.join(" ")}: ${n.failureSummary ?? ""}`.slice(0, SUMMARY_CHARS),
      ),
    }));
}

async function open(page: Page, path: string, { consent = true } = {}): Promise<void> {
  await mockApi(page);
  if (consent) {
    await page.addInitScript(() =>
      localStorage.setItem("cookie_consent", JSON.stringify({ analytics: false })),
    );
  }
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}

for (const path of PAGES) {
  test(`${path} has no serious or critical axe violations`, async ({ page }) => {
    await open(page, path);
    expect(await blockingViolations(page)).toEqual([]);
  });
}

test("the cookie banner has no serious or critical axe violations", async ({
  page,
}) => {
  await open(page, "/", { consent: false });
  expect(await blockingViolations(page)).toEqual([]);
});

/**
 * Error states: a refused submit shows red text on the page, which axe then measures,
 * and focus must land on the first invalid field with its error as the description.
 */
const ERROR_STATES = [
  { path: "/register-candidate", submit: "יצירת חשבון" },
  { path: "/forgot-password", submit: "שליחת קישור איפוס" },
  { path: "/login", submit: "התחברות" },
  { path: `/jobs/${JOB.id}/apply`, submit: "המשך" },
];

for (const { path, submit } of ERROR_STATES) {
  test(`${path} after an empty submit focuses an invalid field and has no blocking violations`, async ({
    page,
  }) => {
    await open(page, path);
    await page.getByRole("button", { name: submit, exact: true }).click();
    const focused = page.locator(":focus");
    await expect(focused).toHaveAttribute("aria-invalid", "true");
    await expect(focused).toHaveAccessibleDescription(/\S/);
    expect(await blockingViolations(page)).toEqual([]);
  });
}

/**
 * #1366: a guest refused because the address has an account follows "שכחת סיסמה?" and
 * presses the browser's Back. The form comes back as it was left, the refusal page
 * included (kept in memory only), and that page still passes axe with its heading focused.
 */
test("Back from the password reset brings the application back, refusal page included", async ({
  page,
}) => {
  await open(page, `/jobs/${JOB.id}/apply`);
  await page.route(`**/api/jobs/${JOB.id}/apply`, (route) =>
    route.fulfill({ status: 409, json: { detail: { error_code: "email_already_registered" } } }),
  );
  const next = () => page.getByRole("button", { name: "המשך", exact: true }).click();
  await page.locator("#full_name").fill("דנה כהן");
  await page.locator("#email").fill("dana@example.com");
  await page.locator("#phone").fill("0501234567");
  await next();
  await page.locator("input[type=file]").setInputFiles({
    name: "dana-cv.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await next();
  await page.locator("#service_concept").fill("שירות מכל הלב");
  for (const name of ["תנאי השימוש", "מדיניות הפרטיות"]) {
    await page.getByRole("checkbox", { name: new RegExp(name) }).check();
  }
  await page.getByRole("button", { name: "שליחת מועמדות" }).click();
  const refusal = page.getByRole("heading", { level: 1, name: "כבר יש חשבון עם הכתובת הזו" });
  await expect(refusal).toBeVisible();

  await page.getByRole("link", { name: "שכחת סיסמה?" }).click();
  await expect(page.locator("#email")).toHaveValue("dana@example.com");
  expect(page.url()).not.toContain("example.com");
  await page.goBack();

  await expect(refusal).toBeFocused();
  expect(await blockingViolations(page)).toEqual([]);
  await page.getByRole("button", { name: "הגשה עם כתובת אימייל אחרת" }).click();
  await expect(page.locator("#full_name")).toHaveValue("דנה כהן");
  await expect(page.locator("#email")).toHaveValue("dana@example.com");
  await next();
  await expect(page.getByText("dana-cv.pdf")).toBeVisible();
  await next();
  await expect(page.locator("#service_concept")).toHaveValue("שירות מכל הלב");
});
