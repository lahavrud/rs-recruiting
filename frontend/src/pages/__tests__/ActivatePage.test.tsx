import { render, screen } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/i18n";
import ActivatePage from "@/pages/ActivatePage";

const { mockActivate } = vi.hoisted(() => ({ mockActivate: vi.fn() }));
vi.mock("@/services/auth", () => ({ activateAccount: mockActivate }));

function http400(detail: string): AxiosError {
  const headers = new AxiosHeaders();
  return new AxiosError("bad request", "ERR_BAD_REQUEST", undefined, undefined, {
    status: 400,
    statusText: "",
    headers,
    config: { headers },
    data: { detail },
  });
}

function renderAt(url: string) {
  render(
    <MemoryRouter initialEntries={[url]}>
      <ActivatePage />
    </MemoryRouter>,
  );
}

describe("ActivatePage", () => {
  beforeEach(() => mockActivate.mockReset());

  it("confirms activation without company-only wording", async () => {
    mockActivate.mockResolvedValueOnce(undefined);
    renderAt("/activate?token=abc");
    expect(await screen.findByText(i18n.t("auth:activate.success.title"))).toBeInTheDocument();
    const message = screen.getByText(i18n.t("auth:activate.success.message"));
    // The same screen serves candidates; "posting jobs" is company language.
    expect(message.textContent).not.toMatch(/משרות/);
  });

  it("says the account is already active when the link was used before", async () => {
    mockActivate.mockRejectedValueOnce(http400("account_already_active"));
    renderAt("/activate?token=abc");
    expect(
      await screen.findByText(i18n.t("auth:activate.alreadyActive.title")),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: i18n.t("auth:activate.success.loginButton") }))
      .toBeInTheDocument();
    expect(screen.queryByText(i18n.t("auth:activate.error.title"))).not.toBeInTheDocument();
  });

  it("keeps the invalid-link screen for other token errors", async () => {
    mockActivate.mockRejectedValueOnce(http400("invalid_activation_token"));
    renderAt("/activate?token=abc");
    expect(await screen.findByText(i18n.t("auth:activate.error.title"))).toBeInTheDocument();
  });

  it("shows the invalid-link screen without a token", () => {
    renderAt("/activate");
    expect(screen.getByText(i18n.t("auth:activate.error.title"))).toBeInTheDocument();
    expect(mockActivate).not.toHaveBeenCalled();
  });
});
