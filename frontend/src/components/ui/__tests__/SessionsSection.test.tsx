import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import SessionsSection from "@/components/ui/SessionsSection";
import i18n from "@/i18n";
import type { SessionRead } from "@/services/auth";

const m = vi.hoisted(() => ({
  listSessions: vi.fn(),
  revokeSession: vi.fn(),
  revokeOtherSessions: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("@/services/auth", () => ({
  listSessions: m.listSessions,
  revokeSession: m.revokeSession,
  revokeOtherSessions: m.revokeOtherSessions,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ logout: m.logout }) }));

const t = (k: string) => i18n.t(k);

function row(id: number, is_current: boolean): SessionRead {
  return {
    id,
    created_at: "2026-12-20T10:00:00Z",
    expires_at: "2026-12-30T10:00:00Z",
    user_agent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/150.0 Safari/537.36",
    is_current,
  };
}

function httpError(status: number): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("fail", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: {},
  });
}

describe("SessionsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.listSessions.mockResolvedValue([row(1, true), row(2, false)]);
  });

  it("marks the current device", async () => {
    render(<SessionsSection />);
    expect(await screen.findAllByText(t("ui:sessions.currentDevice"))).toHaveLength(1);
  });

  it("shows an error with retry, not the empty state, when loading fails", async () => {
    m.listSessions.mockRejectedValueOnce(httpError(500));
    render(<SessionsSection />);
    expect(await screen.findByText(t("ui:sessions.loadError"))).toBeInTheDocument();
    expect(screen.queryByText(t("ui:sessions.empty"))).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: t("common:retry") }));
    expect(await screen.findByText(t("ui:sessions.currentDevice"))).toBeInTheDocument();
    expect(m.listSessions).toHaveBeenCalledTimes(2);
  });

  const rowRevoke = () => screen.findAllByRole("button", { name: /^הסרה:/ });
  const confirmIn = async (label: string) => {
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: label }));
  };

  it("sign out of other devices asks first, keeps this device and reloads", async () => {
    m.revokeOtherSessions.mockResolvedValue(undefined);
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    expect(m.revokeOtherSessions).not.toHaveBeenCalled();
    expect(screen.getByText(t("ui:sessions.confirmOthers.message"))).toBeInTheDocument();

    await confirmIn(t("ui:sessions.logoutOthers"));
    await waitFor(() => expect(m.revokeOtherSessions).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(m.listSessions).toHaveBeenCalledTimes(2));
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("keeps focus in the section after signing out of the others (their button is gone)", async () => {
    m.revokeOtherSessions.mockResolvedValue(undefined);
    render(<SessionsSection />);
    const button = await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") });
    button.focus();
    fireEvent.click(button);
    m.listSessions.mockResolvedValue([row(1, true)]);

    await confirmIn(t("ui:sessions.logoutOthers"));
    await waitFor(() => expect(screen.queryByRole("button", { name: t("ui:sessions.logoutOthers") })).toBeNull());
    await waitFor(() => expect(screen.getByText(t("ui:sessions.description"))).toHaveFocus());
  });

  it("cancelling the confirmation does nothing", async () => {
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    fireEvent.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: t("common:cancel") }),
    );
    expect(m.revokeOtherSessions).not.toHaveBeenCalled();
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("maps 409 to the localized message in an alert, never the raw detail", async () => {
    m.revokeOtherSessions.mockRejectedValue(httpError(409));
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    await confirmIn(t("ui:sessions.logoutOthers"));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(t("ui:sessions.errors.currentUnknown"));
    expect(screen.queryByText(/current_session_unknown/)).not.toBeInTheDocument();
  });

  it("revoking the current row confirms, then logs out locally", async () => {
    m.revokeSession.mockResolvedValue(undefined);
    render(<SessionsSection />);
    fireEvent.click((await rowRevoke())[0]);
    expect(m.revokeSession).not.toHaveBeenCalled();
    expect(screen.getByText(t("ui:sessions.confirmCurrent.message"))).toBeInTheDocument();
    await confirmIn(t("ui:sessions.revoke"));
    await waitFor(() => expect(m.revokeSession).toHaveBeenCalledWith(1));
    await waitFor(() => expect(m.logout).toHaveBeenCalled());
  });

  it("a failed single-row revoke shows an alert, reloads the list and keeps the session", async () => {
    m.revokeSession.mockRejectedValue(httpError(404));
    render(<SessionsSection />);
    fireEvent.click((await rowRevoke())[1]);
    await confirmIn(t("ui:sessions.revoke"));
    expect(await screen.findByRole("alert")).toHaveTextContent(t("common:errors.notFound"));
    await waitFor(() => expect(m.listSessions).toHaveBeenCalledTimes(2));
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("a failed current-row revoke does not log out", async () => {
    m.revokeSession.mockRejectedValue(httpError(500));
    render(<SessionsSection />);
    fireEvent.click((await rowRevoke())[0]);
    await confirmIn(t("ui:sessions.revoke"));
    expect(await screen.findByRole("alert")).toHaveTextContent(t("common:genericError"));
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("the error clears on the next successful action", async () => {
    m.revokeOtherSessions.mockRejectedValueOnce(httpError(500)).mockResolvedValue(undefined);
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    await confirmIn(t("ui:sessions.logoutOthers"));
    await screen.findByRole("alert");
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    await confirmIn(t("ui:sessions.logoutOthers"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("a double click on confirm sends one request", async () => {
    let release!: () => void;
    m.revokeOtherSessions.mockReturnValue(new Promise<void>((r) => (release = r)));
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: t("ui:sessions.logoutOthers") });
    // Both clicks land before React re-renders the button as disabled.
    act(() => {
      confirm.click();
      confirm.click();
    });
    release();
    await waitFor(() => expect(m.listSessions).toHaveBeenCalledTimes(2));
    expect(m.revokeOtherSessions).toHaveBeenCalledTimes(1);
  });

  it("labels each remove button with its device", async () => {
    render(<SessionsSection />);
    const buttons = await rowRevoke();
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAccessibleName(
      t("ui:sessions.revokeLabel").replace("{{device}}", "Chrome / Linux"),
    );
  });

  it("hides the sign-out-others button when this is the only device", async () => {
    m.listSessions.mockResolvedValue([row(1, true)]);
    render(<SessionsSection />);
    await screen.findByText(t("ui:sessions.currentDevice"));
    expect(
      screen.queryByRole("button", { name: t("ui:sessions.logoutOthers") }),
    ).not.toBeInTheDocument();
  });
});
