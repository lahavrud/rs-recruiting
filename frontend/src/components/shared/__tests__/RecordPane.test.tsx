/**
 * A record page (/admin/companies/:id, /admin/candidates/:id) is named by its record: the tab
 * title is the record's name once it loads, and the name, the page's h1, takes the route's focus.
 * At phone width the list and its h1 are hidden behind the record, so the record must carry both.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import RecordPane from "@/components/shared/RecordPane";
import { usePageTitle } from "@/hooks/usePageTitle";

type Rec = { name: string };

function Page({ id }: { id: number | null }) {
  // As the list pages do: their own title only while no record is open.
  usePageTitle(id == null ? "חברות" : null);
  return (
    <RecordPane<Rec>
      id={id}
      fetcher={async () => ({ name: "אופק שירותים" })}
      listPath="/admin/companies"
      listLabel="חברות"
      crumbLabel={(r) => r.name}
      pageTitle={(r) => r.name}
      emptyHeadline="אין חברה"
      notFoundHeadline="לא נמצאה"
      loadErrorMessage="שגיאה"
    >
      {(r) => <h1 data-page-heading>{r.name}</h1>}
    </RecordPane>
  );
}

describe("RecordPane pageTitle", () => {
  it("titles the page with the record and focuses its h1 once it loads", async () => {
    render(
      <MemoryRouter>
        <Page id={5} />
      </MemoryRouter>,
    );
    const heading = await screen.findByRole("heading", { level: 1, name: "אופק שירותים" });
    await waitFor(() => expect(document.title).toBe("אופק שירותים — RS Recruiting"));
    expect(heading).toHaveFocus();
  });

  it("leaves the list page its own title when no record is open", () => {
    render(
      <MemoryRouter>
        <Page id={null} />
      </MemoryRouter>,
    );
    expect(document.title).toBe("חברות — RS Recruiting");
  });
});
