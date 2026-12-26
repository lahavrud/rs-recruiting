/**
 * Site audit B7: after "request export" / "request account deletion" the
 * confirmation text shared one row with the button and squeezed it to ~60px
 * (three lines of text). The message now stacks under the button. jsdom has
 * no layout, so this checks the structure that prevents the squeeze.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import AccountDeletionSection from "@/pages/candidate/components/AccountDeletionSection";
import DataExportSection from "@/pages/candidate/components/DataExportSection";
import { requestAccountDeletion, requestDataExport } from "@/services/candidate";

vi.mock("@/services/candidate", () => ({
  requestAccountDeletion: vi.fn(),
  requestDataExport: vi.fn(),
}));

const t = (key: string) => i18n.t(key);

beforeEach(() => {
  vi.mocked(requestAccountDeletion).mockReset().mockResolvedValue(undefined);
  vi.mocked(requestDataExport).mockReset().mockResolvedValue(undefined);
});

describe.each([
  ["export", DataExportSection, "candidate:profile.export.request", "candidate:profile.export.queuedMessage"],
  ["deletion", AccountDeletionSection, "candidate:profile.deletion.request", "candidate:profile.deletion.sentMessage"],
] as const)("%s request confirmation", (_name, Section, buttonKey, messageKey) => {
  it("stacks the message under the button instead of beside it", async () => {
    render(<Section />);
    const button = screen.getByRole("button", { name: t(buttonKey) });
    fireEvent.click(button);

    const message = await screen.findByText(t(messageKey));
    expect(screen.getByRole("status")).toContainElement(message);
    // Same column container, message after the button: never one flex row.
    const column = button.parentElement!;
    expect(column).toHaveClass("flex-col");
    expect(column).toContainElement(message);
    expect(button.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("export description", () => {
  // Lahav, 2026-12-26: the export holds what the candidate gave and their
  // applications, not every record about them, so the copy must not say "all".
  it("says what the export holds, without promising all data", () => {
    render(<DataExportSection />);
    expect(
      screen.getByText(/^ניתן לבקש העתק של הפרטים שמסרתם ושל ההגשות שלכם\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/כל הנתונים/)).not.toBeInTheDocument();
  });
});
