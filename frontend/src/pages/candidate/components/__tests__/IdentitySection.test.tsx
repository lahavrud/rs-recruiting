import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import i18n from "@/i18n";
import IdentitySection from "@/pages/candidate/components/IdentitySection";
import type { CandidateMeRead } from "@/services/candidate";

const { mockPatchMe } = vi.hoisted(() => ({ mockPatchMe: vi.fn() }));
vi.mock("@/services/candidate", () => ({ patchMe: mockPatchMe }));

const t = (key: string) => i18n.t(key);
const ME = { full_name: "דנה כהן", email: "dana@example.com" } as CandidateMeRead;

describe("IdentitySection", () => {
  beforeEach(() => mockPatchMe.mockReset());

  it("checks the name itself: the error is under the field, in Hebrew, and focused", async () => {
    render(<IdentitySection me={ME} onChange={vi.fn()} />);
    const name = screen.getByRole("textbox", { name: t("candidate:profile.identity.fullName") });
    // The browser's own bubble would stop the submit before this check.
    expect(name.closest("form")).toHaveAttribute("novalidate");
    fireEvent.change(name, { target: { value: " " } });
    fireEvent.submit(name.closest("form")!);

    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toBeInvalid();
    expect(name).toHaveAccessibleDescription(t("candidate:profile.identity.errors.fullNameRequired"));
    expect(mockPatchMe).not.toHaveBeenCalled();
  });

  it("refuses a one-letter name, and clears the error on typing", async () => {
    render(<IdentitySection me={ME} onChange={vi.fn()} />);
    const name = screen.getByRole("textbox", { name: t("candidate:profile.identity.fullName") });
    fireEvent.change(name, { target: { value: "ד" } });
    fireEvent.submit(name.closest("form")!);

    await waitFor(() =>
      expect(name).toHaveAccessibleDescription(t("candidate:profile.identity.errors.fullNameMin")),
    );
    fireEvent.change(name, { target: { value: "דנ" } });
    expect(name).not.toBeInvalid();
  });
});
