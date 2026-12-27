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

function Page({ id, entity }: { id: number | null; entity?: Rec }) {
  // As the list pages do: their own title only while no record is open.
  usePageTitle(id == null ? "חברות" : null);
  return (
    <RecordPane<Rec>
      id={id}
      entity={entity}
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
  const A = { name: "אופק שירותים" };
  const B = { name: "נגב תעשיות" };
  const tree = (id: number, entity: Rec) => (
    <MemoryRouter>
      <Page id={id} entity={entity} />
    </MemoryRouter>
  );

  it("focuses the new record's h1 when the rail swaps a preloaded record for another", async () => {
    const { rerender } = render(tree(1, A));
    expect(await screen.findByRole("heading", { level: 1, name: A.name })).toHaveFocus();
    // The user is now on something else (a rail row), as after a click.
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();
    rerender(tree(2, B));
    const next = await screen.findByRole("heading", { level: 1, name: B.name });
    await waitFor(() => expect(next).toHaveFocus());
    expect(document.title).toBe("נגב תעשיות — RS Recruiting");
    other.remove();
  });

  it("leaves focus alone when the same record is renamed", async () => {
    const { rerender } = render(tree(1, A));
    const heading = await screen.findByRole("heading", { level: 1, name: A.name });
    expect(heading).toHaveFocus();
    const other = document.createElement("button");
    document.body.append(other);
    other.focus();
    rerender(tree(1, { name: "אופק שירותים בע״מ" }));
    await waitFor(() => expect(document.title).toBe("אופק שירותים בע״מ — RS Recruiting"));
    expect(screen.getByRole("heading", { level: 1 })).toBe(heading);
    expect(other).toHaveFocus();
    other.remove();
  });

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

  it("a record that is not found is the page's one h1 and takes focus", async () => {
    const err = Object.assign(new Error("nf"), { isAxiosError: true, response: { status: 404 } });
    render(
      <MemoryRouter>
        <RecordPane<Rec>
          id={9}
          fetcher={async () => {
            throw err;
          }}
          listPath="/admin/companies"
          listLabel="חברות"
          crumbLabel={(r) => r.name}
          pageTitle={(r) => r.name}
          emptyHeadline="אין חברה"
          notFoundHeadline="לא נמצאה."
          loadErrorMessage="שגיאה"
        >
          {(r) => <h1 data-page-heading>{r.name}</h1>}
        </RecordPane>
      </MemoryRouter>,
    );
    const h1 = await screen.findByRole("heading", { level: 1, name: "לא נמצאה." });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await waitFor(() => expect(h1).toHaveFocus());
    // The tab title drops the sentence's period.
    expect(document.title).toBe("לא נמצאה — RS Recruiting");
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
