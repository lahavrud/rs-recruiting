import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { vi } from "vitest";

import "@/i18n";
import MfaRecoveryRow from "@/pages/admin/settings/components/MfaRecoveryRow";

const mockRegenerate = vi.fn();
const regenerate = async (code: string) => (await mockRegenerate(code)).recovery_codes as string[];

function apiError(status: number, detail: string, headers: Record<string, string> = {}): AxiosError {
  return new AxiosError("fail", "ERR", undefined, undefined, {
    status,
    statusText: "",
    headers,
    config: { headers: new AxiosHeaders() },
    data: { detail },
  });
}

const CREATE = { name: "יצירת קודים חדשים" };

async function renderRow(remaining: number | null = 8) {
  render(<MfaRecoveryRow id="recovery" remaining={remaining} regenerate={regenerate} />);
  return screen.getByRole("button", CREATE);
}

function open(trigger: HTMLElement) {
  fireEvent.click(trigger);
  return screen.getByRole("textbox");
}

function submit(value: string) {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value } });
  fireEvent.submit(field.closest("form")!);
}

describe("MfaRecoveryRow", () => {
  beforeEach(() => {
    mockRegenerate.mockReset();
  });

  it("is one quiet row: the count, the action, and nothing else", async () => {
    const trigger = await renderRow(8);

    expect(screen.getByTestId("recovery-remaining").textContent).toBe("נותרו 8 קודים");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [1, "נותר קוד אחד"],
    [2, "נותרו שני קודים"],
    [0, "לא נותרו קודים"],
  ])("warns when %i codes are left", async (count, text) => {
    await renderRow(count);

    const line = screen.getByTestId("recovery-remaining");
    expect(line.textContent).toContain(text);
    expect(line.textContent).toContain("כדאי ליצור קודים חדשים");
    expect(line.className).toContain("text-warning");
  });

  it("does not warn above the threshold", async () => {
    await renderRow(4);

    const line = screen.getByTestId("recovery-remaining");
    expect(line.textContent).not.toContain("כדאי");
    expect(line.className).not.toContain("text-warning");
  });

  it("shows no count until it is known, but the action is there", async () => {
    const trigger = await renderRow(null);

    expect(screen.queryByTestId("recovery-remaining")).toBeNull();
    expect(trigger).toBeDefined();
  });

  it("opens inline with focus in the code field", async () => {
    const trigger = await renderRow();

    const field = open(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(/מחליפים את הקודמים/)).toBeDefined();
    expect(field).toHaveFocus();
  });

  it("returns focus to the row's button on cancel", async () => {
    const trigger = await renderRow();
    open(trigger);

    fireEvent.click(screen.getByRole("button", { name: "ביטול" }));

    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("closes again from the row's own button", async () => {
    const trigger = await renderRow();
    open(trigger);

    fireEvent.click(trigger);

    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it("shows the new codes once, then collapses to the row with the new count", async () => {
    const trigger = await renderRow(1);
    mockRegenerate.mockResolvedValue({ recovery_codes: ["aaaaa-bbbbb", ...Array.from({ length: 7 }, (_, i) => `code${i}-xxxxx`)] });
    open(trigger);

    submit("123 456");

    await waitFor(() => expect(mockRegenerate).toHaveBeenCalledWith("123456"));
    expect(await screen.findByText("aaaaa-bbbbb")).toBeDefined();
    // The field is gone, so focus moves to "שמרתי" rather than to the page.
    const saved = screen.getByRole("button", { name: "שמרתי" });
    await waitFor(() => expect(saved).toHaveFocus());
    expect(screen.getByRole("button", { name: /העתק/ })).toBeDefined();

    fireEvent.click(saved);

    await waitFor(() => expect(screen.queryByText("aaaaa-bbbbb")).toBeNull());
    expect(trigger).toHaveFocus();
    expect(screen.getByTestId("recovery-remaining").textContent).toBe("נותרו 8 קודים");

    // Opening again asks for a code again; the codes do not come back.
    open(trigger);
    expect(screen.queryByText("aaaaa-bbbbb")).toBeNull();
  });

  it("cannot be closed from the row while the new codes are shown (the old set is already revoked)", async () => {
    const trigger = await renderRow(1);
    mockRegenerate.mockResolvedValue({ recovery_codes: ["aaaaa-bbbbb"] });
    open(trigger);
    submit("123456");
    expect(await screen.findByText("aaaaa-bbbbb")).toBeDefined();

    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(screen.getByText("aaaaa-bbbbb")).toBeDefined();
    expect(screen.getByRole("button", { name: "שמרתי" })).toBeDefined();

    // Only "שמרתי" lets go of them; the row is usable again.
    fireEvent.click(screen.getByRole("button", { name: "שמרתי" }));
    await waitFor(() => expect(screen.queryByText("aaaaa-bbbbb")).toBeNull());
    expect(trigger).toBeEnabled();
    expect(trigger).toHaveFocus();
  });

  it("does not submit a code shorter than six digits", async () => {
    const trigger = await renderRow();
    open(trigger);

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "123" } });

    expect(screen.getByRole("button", { name: "יצירה" })).toHaveAttribute("disabled");
  });

  describe("errors stay in the open row, with focus back in the field", () => {
    async function failWith(error: AxiosError) {
      const trigger = await renderRow(5);
      mockRegenerate.mockRejectedValue(error);
      open(trigger);
      await act(async () => submit("000000"));
      const alert = await screen.findByRole("alert");
      expect(screen.getByRole("textbox")).toHaveFocus();
      expect(screen.getByRole("textbox")).toHaveValue("");
      return alert.textContent;
    }

    it("says when the code is wrong", async () => {
      expect(await failWith(apiError(401, "invalid_mfa_code"))).toMatch(/הקוד שגוי/);
    });

    it("gives the lock time when the account is locked", async () => {
      expect(await failWith(apiError(429, "mfa_locked", { "retry-after": "600" }))).toContain("10 דקות");
    });

    it("maps a plain rate limit to a Hebrew message", async () => {
      expect(await failWith(apiError(429, "x"))).toMatch(/יותר מדי ניסיונות/);
    });

    it("never shows the backend's own text", async () => {
      expect(await failWith(apiError(500, "Internal Server Error"))).toBe("יצירת הקודים נכשלה. נסו שוב.");
    });
  });
});
