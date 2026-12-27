import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import MobileEntityCard from "@/components/admin/MobileEntityCard";
import Logo from "@/components/ui/Logo";
import i18n from "@/i18n";
import CandidatesTable from "@/pages/admin/components/CandidatesTable";
import type { CandidateAdminRead } from "@/types/candidates";

const t = (key: string, options?: Record<string, unknown>) => i18n.t(key, options);

function candidate(id: number, full_name: string): CandidateAdminRead {
  return {
    id,
    full_name,
    email: `candidate${id}@example.com`,
    phone: null,
    resume_path: null,
    resume_summary: null,
    linkedin_url: null,
    consent_given_at: null,
    consent_policy_version: null,
    tos_accepted_at: null,
    tos_version: null,
    created_at: "2026-12-26T09:00:00Z",
    deleted_at: null,
    has_account: false,
    is_deleted: false,
    user_email: null,
    user_is_active: null,
  } as CandidateAdminRead;
}

function renderTable(onView = vi.fn()) {
  render(
    <MemoryRouter>
      <CandidatesTable
        candidates={[candidate(1, "דנה לוי"), candidate(2, "רועי טל")]}
        sort="created_at"
        order="desc"
        onSort={vi.fn()}
        onView={onView}
        onDelete={vi.fn()}
        sentinelRef={vi.fn()}
        isFetchingMore={false}
      />
    </MemoryRouter>,
  );
  return onView;
}

describe("admin row names", () => {
  it("names each row menu after its row, so no two read the same", () => {
    renderTable();
    for (const name of ["דנה לוי", "רועי טל"]) {
      expect(screen.getByRole("button", { name: t("common:moreFor", { name }) })).toBeInTheDocument();
    }
  });

  it("opens a desktop candidate row from the keyboard, through its name", () => {
    const onView = renderTable();
    const open = screen.getByRole("button", { name: "דנה לוי" });
    open.focus();
    fireEvent.click(open);
    expect(onView).toHaveBeenCalledTimes(1);
    expect(onView).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }));
  });

  it("names a phone card by what it shows, not by a generic 'show details'", () => {
    render(
      <MobileEntityCard title={<span>אקמה בע״מ</span>}>
        <p>פרטים</p>
      </MobileEntityCard>,
    );
    const row = screen.getByRole("button", { expanded: false });
    expect(row).toHaveAccessibleName("אקמה בע״מ");
  });

  it("gives the logo no name of its own next to the visible name", () => {
    render(
      <a href="/">
        <Logo isDecorative />
        RS Recruiting
      </a>,
    );
    expect(screen.getByRole("link")).toHaveAccessibleName("RS Recruiting");
    render(<Logo />);
    expect(screen.getByRole("img", { name: "RS Recruiting" })).toBeInTheDocument();
  });
});
