import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import AdminRouteFallback from "@/components/admin/AdminRouteFallback";
import { JOB_ASIDE_SURFACE_CLS, JOB_GRID_CLS } from "@/components/admin/workspace/jobLayout";

function at(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AdminRouteFallback />
    </MemoryRouter>,
  );
}

describe("AdminRouteFallback", () => {
  it("shows the job page's two-column skeleton, built from the page's own layout classes", () => {
    const { container } = at("/admin/jobs/7");
    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toBe(JOB_GRID_CLS);
    expect(root.className).toContain("wide:grid-cols-[320px_minmax(0,1fr)]");
    const column = root.firstElementChild as HTMLElement;
    expect(column.className).toContain(JOB_ASIDE_SURFACE_CLS);
    expect(screen.getByRole("status", { name: "טוען…" })).toBeInTheDocument();
  });

  it("shows a single quiet list elsewhere", () => {
    const { container } = at("/admin/companies");
    expect(container.querySelector(".wide\\:grid")).toBeNull();
    expect(screen.getByRole("status", { name: "טוען…" })).toBeInTheDocument();
  });
});
