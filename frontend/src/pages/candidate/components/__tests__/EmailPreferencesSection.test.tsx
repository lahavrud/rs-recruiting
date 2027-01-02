import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import EmailPreferencesSection from "@/pages/candidate/components/EmailPreferencesSection";
import type { CandidateMeRead } from "@/services/candidate";

const { mockSet } = vi.hoisted(() => ({ mockSet: vi.fn() }));
vi.mock("@/services/candidate", () => ({ setStatusEmails: mockSet }));

const ME: CandidateMeRead = {
  id: 1,
  email: "dana@example.com",
  full_name: "דנה",
  phone: null,
  linkedin_url: null,
  resume_path: null,
  resume_filename: null,
  consent_given_at: null,
  consent_policy_version: null,
  created_at: "2026-12-01T08:00:00Z",
  status_emails_off_at: null,
};

const box = () =>
  screen.getByRole("checkbox", {
    name: i18n.t("candidate:profile.emailPreferences.statusEmails"),
  });

describe("EmailPreferencesSection", () => {
  beforeEach(() => mockSet.mockReset());

  it("shows the status emails on while they are sent", () => {
    render(<EmailPreferencesSection me={ME} onChange={vi.fn()} />);
    expect(box()).toBeChecked();
    expect(box()).toHaveAccessibleDescription(
      i18n.t("candidate:profile.emailPreferences.hint"),
    );
  });

  it("turns them off and hands the saved profile up", async () => {
    const off = { ...ME, status_emails_off_at: "2027-01-01T08:00:00Z" };
    mockSet.mockResolvedValueOnce(off);
    const onChange = vi.fn();
    render(<EmailPreferencesSection me={ME} onChange={onChange} />);

    fireEvent.click(box());

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(off));
    expect(mockSet).toHaveBeenCalledWith(false);
  });

  it("turns them back on for a candidate who opted out", async () => {
    mockSet.mockResolvedValueOnce(ME);
    render(
      <EmailPreferencesSection
        me={{ ...ME, status_emails_off_at: "2027-01-01T08:00:00Z" }}
        onChange={vi.fn()}
      />,
    );
    expect(box()).not.toBeChecked();

    fireEvent.click(box());

    await waitFor(() => expect(mockSet).toHaveBeenCalledWith(true));
  });

  it("keeps keyboard focus on the box through a save, and ignores changes while it runs", async () => {
    let answer: (me: CandidateMeRead) => void = () => undefined;
    mockSet.mockReturnValueOnce(new Promise<CandidateMeRead>((resolve) => (answer = resolve)));
    render(<EmailPreferencesSection me={ME} onChange={vi.fn()} />);
    box().focus();

    fireEvent.click(box());
    // In flight: still focusable and announced as busy, never `disabled` (that drops focus to <body>).
    expect(box()).toBeEnabled();
    expect(box()).toHaveAttribute("aria-disabled", "true");
    expect(box()).toHaveFocus();
    fireEvent.click(box());
    expect(mockSet).toHaveBeenCalledTimes(1);

    answer({ ...ME, status_emails_off_at: "2027-01-01T08:00:00Z" });
    await waitFor(() => expect(box()).not.toHaveAttribute("aria-disabled", "true"));
    expect(box()).toHaveFocus();
  });

  it("says so when the change was not saved", async () => {
    mockSet.mockRejectedValueOnce(new Error("offline"));
    render(<EmailPreferencesSection me={ME} onChange={vi.fn()} />);

    fireEvent.click(box());

    expect(
      await screen.findByText(i18n.t("candidate:profile.emailPreferences.error")),
    ).toBeInTheDocument();
    expect(box()).toBeChecked();
  });
});
