/**
 * PR #1260 review: the phone apply bar is portaled to the end of <body>, so
 * it sits outside <main> and after the footer. It is a labelled region so
 * screen reader and keyboard users can find it as a landmark.
 */
import { render, screen } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import JobDetailPage from "@/pages/public/JobDetailPage";
import type { JobPublicRead } from "@/types/jobs";

vi.mock("@/utils/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/services/jobs", () => ({
  getPublicJob: vi.fn(
    async () =>
      ({
        id: 7,
        title: "מנהל אחזקה",
        location: "חיפה",
        description: "ניהול צוות אחזקה.",
        requirements: ["ניסיון בניהול"],
        tags: [],
        my_application: null,
      }) as unknown as JobPublicRead,
  ),
}));

describe("the phone apply bar", () => {
  it("is a labelled region holding the apply link", async () => {
    render(
      <HelmetProvider>
        <MemoryRouter initialEntries={["/jobs/7"]}>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetailPage />} />
          </Routes>
        </MemoryRouter>
      </HelmetProvider>,
    );

    const bar = await screen.findByRole("region", { name: i18n.t("publicJobs:detail.applyBarLabel") });
    expect(bar.parentElement).toBe(document.body);
    expect(bar.querySelector("a[href='/jobs/7/apply']")).not.toBeNull();
  });
});
