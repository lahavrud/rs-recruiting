import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import Dialog from "@/components/ui/Dialog";

const phrase = { value: "דנה כהן", label: "הקלדת השם" };

function renderConfirm(open: boolean) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={() => undefined}
      title="מחיקה"
      message="m"
      confirmLabel="מחיקה"
      variant="destructive"
      onConfirm={() => undefined}
      confirmPhrase={phrase}
    />
  );
}

describe("ConfirmDialog", () => {
  it("asks for the phrase again after the parent closes it", () => {
    const { rerender } = render(renderConfirm(true));
    fireEvent.change(screen.getByLabelText("הקלדת השם"), { target: { value: "דנה כהן" } });
    expect(screen.getByRole("button", { name: "מחיקה" })).toBeEnabled();

    rerender(renderConfirm(false));
    rerender(renderConfirm(true));
    expect(screen.getByLabelText("הקלדת השם")).toHaveValue("");
    expect(screen.getByRole("button", { name: "מחיקה" })).toBeDisabled();
  });
});

describe("Dialog", () => {
  it("stacks a dialog opened from another above it, overlay included", () => {
    render(
      <Dialog open onOpenChange={() => undefined} title="חיפוש">
        <ConfirmDialog open onOpenChange={() => undefined} title="מחיקה" message="m" onConfirm={() => undefined} />
      </Dialog>,
    );
    // Portaled siblings; the outer one is aria-hidden behind the inner, so found by its text.
    const dialogs = screen.getAllByRole("dialog", { hidden: true });
    const outer = dialogs.find((d) => d.textContent?.startsWith("חיפוש"));
    const inner = dialogs.find((d) => d.textContent?.startsWith("מחיקה"));
    expect(outer?.className).toContain("z-50");
    expect(inner?.className).toContain("z-[56]");
    expect(inner?.previousElementSibling?.className).toContain("z-[55]");
  });
});
