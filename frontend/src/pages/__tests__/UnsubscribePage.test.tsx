import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SUPPORT_EMAIL } from "@/constants/contact";
import i18n from "@/i18n";
import UnsubscribePage from "@/pages/UnsubscribePage";

const { mockUnsubscribe } = vi.hoisted(() => ({ mockUnsubscribe: vi.fn() }));
vi.mock("@/services/candidate", () => ({ unsubscribeByToken: mockUnsubscribe }));

function httpError(status: number): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("error", "ERR_BAD_REQUEST", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers },
    data: { detail: "x" },
  });
}

function renderAt(url: string) {
  render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[url]}>
        <UnsubscribePage />
      </MemoryRouter>
    </HelmetProvider>,
  );
}

const confirm = () =>
  screen.getByRole("button", { name: i18n.t("candidate:unsubscribe.confirm") });

describe("UnsubscribePage", () => {
  beforeEach(() => mockUnsubscribe.mockReset());

  it("changes nothing on load: only the button unsubscribes", () => {
    renderAt("/unsubscribe?token=42.abc");
    expect(screen.getByText(i18n.t("candidate:unsubscribe.title"))).toBeInTheDocument();
    expect(mockUnsubscribe).not.toHaveBeenCalled();
  });

  it("asks search engines not to index it, in every state", async () => {
    const robots = () =>
      document.head.querySelector('meta[name="robots"]')?.getAttribute("content");
    renderAt("/unsubscribe?token=42.abc");
    await waitFor(() => expect(robots()).toBe("noindex,nofollow"));

    mockUnsubscribe.mockRejectedValueOnce(httpError(400));
    fireEvent.click(confirm());
    await screen.findByText(i18n.t("candidate:unsubscribe.error.invalidTitle"));
    expect(robots()).toBe("noindex,nofollow");
  });

  it("unsubscribes with the link's token and says it is done", async () => {
    mockUnsubscribe.mockResolvedValueOnce(undefined);
    renderAt("/unsubscribe?token=42.abc");
    fireEvent.click(confirm());
    expect(
      await screen.findByText(i18n.t("candidate:unsubscribe.success.title")),
    ).toBeInTheDocument();
    expect(mockUnsubscribe).toHaveBeenCalledWith("42.abc");
  });

  it("sends a bad link to support", async () => {
    mockUnsubscribe.mockRejectedValueOnce(httpError(400));
    renderAt("/unsubscribe?token=42.forged");
    fireEvent.click(confirm());
    expect(
      await screen.findByText(i18n.t("candidate:unsubscribe.error.invalidTitle")),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: SUPPORT_EMAIL })).toHaveAttribute(
      "href",
      `mailto:${SUPPORT_EMAIL}`,
    );
  });

  it("offers a retry when the link is fine but the request failed", async () => {
    mockUnsubscribe.mockRejectedValueOnce(httpError(429)).mockResolvedValueOnce(undefined);
    renderAt("/unsubscribe?token=42.abc");
    fireEvent.click(confirm());
    fireEvent.click(
      await screen.findByRole("button", { name: i18n.t("candidate:unsubscribe.error.retry") }),
    );
    expect(
      await screen.findByText(i18n.t("candidate:unsubscribe.success.title")),
    ).toBeInTheDocument();
  });

  it("shows the bad-link screen without a token", () => {
    renderAt("/unsubscribe");
    expect(
      screen.getByText(i18n.t("candidate:unsubscribe.error.invalidTitle")),
    ).toBeInTheDocument();
    expect(mockUnsubscribe).not.toHaveBeenCalled();
  });
});
