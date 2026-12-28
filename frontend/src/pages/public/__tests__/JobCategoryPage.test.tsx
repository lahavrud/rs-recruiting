import { render, screen } from "@testing-library/react";
import { AxiosError } from "axios";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import JobCategoryPage from "@/pages/public/JobCategoryPage";
import type { JobCategoryRead, JobPublicRead } from "@/types/jobs";

const mocks = vi.hoisted(() => ({
  hub: null as unknown,
  seo: [] as Record<string, unknown>[],
}));

vi.mock("@/components/ui/SeoHead", () => ({
  default: (props: Record<string, unknown>) => {
    mocks.seo.push(props);
    return null;
  },
}));
vi.mock("@/services/jobs", () => ({
  getJobCategory: vi.fn(async () => {
    if (mocks.hub instanceof Error) throw mocks.hub;
    return mocks.hub as JobCategoryRead;
  }),
}));
vi.mock("@/pages/NotFoundPage", () => ({ default: () => <p>not-found-page</p> }));

const JOB = {
  id: 5,
  title: "מנהל אחזקה",
  short_description: "תיאור קצר",
  description: "x",
  requirements: [],
  tags: [],
  is_featured: true,
  location: "תל אביב",
  salary_min: 20000,
  salary_max: 22000,
  created_at: "2026-12-01T09:00:00Z",
  category: "nihul-veachzakat-mivnim",
} as unknown as JobPublicRead;

const HUB = {
  slug: "nihul-veachzakat-mivnim",
  name: "אחזקה ותפעול נכסים",
  h1: "דרושים באחזקת מבנים ותפעול נכסים",
  intro: "משרות באחזקת מבנים.",
  seo_title: "דרושים מנהל אחזקה | RS Recruiting",
  seo_description: "תיאור",
  article_slugs: ["mah-ze-nihul-mabnim", "no-such-article"],
  jobs: [JOB],
} satisfies JobCategoryRead;

function renderHub() {
  render(
    <MemoryRouter initialEntries={["/jobs/category/nihul-veachzakat-mivnim"]}>
      <Routes>
        <Route path="/jobs/category/:slug" element={<JobCategoryPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const lastSeo = () => mocks.seo.at(-1) as Record<string, unknown>;

describe("JobCategoryPage", () => {
  beforeEach(() => {
    mocks.seo.length = 0;
  });

  it("shows the H1, intro, jobs and related articles, and is indexable", async () => {
    mocks.hub = HUB;
    renderHub();
    expect(await screen.findByRole("heading", { level: 1, name: HUB.h1 })).toBeInTheDocument();
    expect(screen.getByText(HUB.intro)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /מנהל אחזקה/ })).toHaveAttribute("href", "/jobs/5");
    expect(
      screen.getByRole("link", { name: /מה זה ניהול מבנים/ }),
    ).toHaveAttribute("href", "/articles/mah-ze-nihul-mabnim");
    expect(lastSeo().noIndex).toBe(false);
    expect(lastSeo().title).toBe(HUB.seo_title);
    expect(lastSeo().canonical).toMatch(/\/jobs\/category\/nihul-veachzakat-mivnim$/);
    const graph = (lastSeo().structuredData as { "@graph": { "@type": string }[] })["@graph"];
    expect(graph.map((n) => n["@type"])).toEqual(["BreadcrumbList", "ItemList"]);
    const crumbs = (graph[0] as { itemListElement: { name: string }[] }).itemListElement;
    expect(crumbs.map((c) => c.name)).toEqual(["RS Recruiting", "משרות", HUB.name]);
  });

  it("an empty hub is not a 404: it says so, links to /jobs and is noindex", async () => {
    mocks.hub = { ...HUB, jobs: [] };
    renderHub();
    expect(await screen.findByText("אין כרגע משרות פתוחות בתחום הזה.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "לכל המשרות הפתוחות" })).toHaveAttribute(
      "href",
      "/jobs",
    );
    expect(lastSeo().noIndex).toBe(true);
    expect(lastSeo().follow).toBe(true);
  });

  it("an unknown slug renders the not-found page", async () => {
    mocks.hub = new AxiosError("nope", "ERR", undefined, undefined, {
      status: 404,
    } as never);
    renderHub();
    expect(await screen.findByText("not-found-page")).toBeInTheDocument();
  });
});
