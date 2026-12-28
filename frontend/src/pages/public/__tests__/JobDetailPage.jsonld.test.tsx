/**
 * The JobPosting JSON-LD must agree with the server prerender
 * (services/api/rs_api/api/seo/_jsonld.py): no invented validThrough, and
 * datePosted is when the job went live, not when its draft was created.
 */
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import JobDetailPage from "@/pages/public/JobDetailPage";
import type { JobPublicRead } from "@/types/jobs";

const mocks = vi.hoisted(() => ({
  job: {} as Record<string, unknown>,
  structuredData: [] as Record<string, unknown>[],
}));

// SeoHead hands its JSON-LD to react-helmet-async, which jsdom doesn't flush
// into <head> synchronously; capture the object it is given instead.
vi.mock("@/components/ui/SeoHead", () => ({
  default: ({ structuredData }: { structuredData: Record<string, unknown> }) => {
    mocks.structuredData.push(structuredData);
    return null;
  },
}));

vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(async () => mocks.job as unknown as JobPublicRead),
}));

const BASE = {
  id: 7,
  title: "מנהל אחזקה",
  location: "חיפה",
  description: "ניהול צוות אחזקה.",
  requirements: [],
  tags: [],
  salary_min: 10000,
  salary_max: 15000,
  created_at: "2026-05-01T08:00:00Z",
  my_application: null,
};

async function renderAndReadPosting(): Promise<Record<string, unknown>> {
  render(
    <MemoryRouter initialEntries={["/jobs/7"]}>
      <Routes>
        <Route path="/jobs/:id" element={<JobDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1, name: "מנהל אחזקה" });
  const graph = (mocks.structuredData.at(-1)?.["@graph"] ?? []) as Record<string, unknown>[];
  const posting = graph.find((n) => n["@type"] === "JobPosting");
  expect(posting).toBeDefined();
  return posting as Record<string, unknown>;
}

describe("JobPosting JSON-LD", () => {
  it("has no validThrough and takes datePosted from published_at", async () => {
    mocks.job = { ...BASE, published_at: "2026-06-15T09:30:00Z" };
    const posting = await renderAndReadPosting();
    expect(posting.datePosted).toBe("2026-06-15T09:30:00Z");
    expect("validThrough" in posting).toBe(false);
  });

  it("falls back to created_at when published_at is null", async () => {
    mocks.job = { ...BASE, published_at: null };
    const posting = await renderAndReadPosting();
    expect(posting.datePosted).toBe("2026-05-01T08:00:00Z");
    expect("validThrough" in posting).toBe(false);
  });
});
