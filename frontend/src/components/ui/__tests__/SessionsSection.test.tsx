import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

  it("sign out of other devices asks first, keeps this device and reloads", async () => {
    m.revokeOtherSessions.mockResolvedValue(undefined);
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    expect(m.revokeOtherSessions).not.toHaveBeenCalled();
    expect(screen.getByText(t("ui:sessions.confirmOthers.message"))).toBeInTheDocument();

    const confirm = screen
      .getAllByRole("button", { name: t("ui:sessions.logoutOthers") })
      .at(-1)!;
    fireEvent.click(confirm);
    await waitFor(() => expect(m.revokeOtherSessions).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(m.listSessions).toHaveBeenCalledTimes(2));
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("cancelling the confirmation does nothing", async () => {
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    fireEvent.click(screen.getByRole("button", { name: t("common:cancel") }));
    expect(m.revokeOtherSessions).not.toHaveBeenCalled();
    expect(m.logout).not.toHaveBeenCalled();
  });

  it("maps 409 to the localized message, never the raw detail", async () => {
    m.revokeOtherSessions.mockRejectedValue(httpError(409));
    render(<SessionsSection />);
    fireEvent.click(await screen.findByRole("button", { name: t("ui:sessions.logoutOthers") }));
    fireEvent.click(
      screen.getAllByRole("button", { name: t("ui:sessions.logoutOthers") }).at(-1)!,
    );
    expect(await screen.findByText(t("ui:sessions.errors.currentUnknown"))).toBeInTheDocument();
    expect(screen.queryByText(/current_session_unknown/)).not.toBeInTheDocument();
  });

  it("revoking the current row confirms, then logs out locally", async () => {
    m.revokeSession.mockResolvedValue(undefined);
    render(<SessionsSection />);
    const removeButtons = await screen.findAllByRole("button", { name: t("ui:sessions.revoke") });
    fireEvent.click(removeButtons[0]);
    expect(m.revokeSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: t("ui:sessions.revoke") }).at(-1)!);
    await waitFor(() => expect(m.revokeSession).toHaveBeenCalledWith(1));
    await waitFor(() => expect(m.logout).toHaveBeenCalled());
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
