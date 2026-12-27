import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import "@/i18n";
import SecuritySection from "@/pages/candidate/components/SecuritySection";

const { changePassword } = vi.hoisted(() => ({ changePassword: vi.fn() }));
vi.mock("@/services/candidate", () => ({ changePassword }));

function submit() {
  fireEvent.change(screen.getByLabelText("סיסמה נוכחית"), { target: { value: "Old-Pass1" } });
  fireEvent.change(screen.getByLabelText("סיסמה חדשה"), { target: { value: "Fresh-Pass1!" } });
  fireEvent.change(screen.getByLabelText("אימות סיסמה חדשה"), { target: { value: "Fresh-Pass1!" } });
  fireEvent.click(screen.getByRole("button", { name: "החלפת סיסמה" }));
}

beforeEach(() => vi.clearAllMocks());

describe("SecuritySection", () => {
  it("tells the page once the change went through, so it can read the sessions again", async () => {
    changePassword.mockResolvedValue(undefined);
    const onChanged = vi.fn();
    render(<SecuritySection onChanged={onChanged} />);
    submit();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(screen.getByText("הסיסמה הוחלפה בהצלחה")).toBeInTheDocument();
  });

  it("does not when the change was refused", async () => {
    changePassword.mockRejectedValue(Object.assign(new Error("401"), { isAxiosError: true, response: { status: 401 } }));
    const onChanged = vi.fn();
    render(<SecuritySection onChanged={onChanged} />);
    submit();
    expect(await screen.findByText("הסיסמה הנוכחית שגויה.")).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
