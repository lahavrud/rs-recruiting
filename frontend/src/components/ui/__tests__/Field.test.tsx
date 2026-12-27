import { useState } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import "@/i18n";
import Field from "@/components/ui/Field";

describe("Field with an id (explicit label)", () => {
  it("names the control by its label only, without the star", () => {
    render(
      <Field label="שם מלא" id="full_name" required>
        <input id="full_name" name="full_name" />
      </Field>,
    );
    expect(screen.getByRole("textbox", { name: "שם מלא" })).toBeInTheDocument();
  });

  it("links the error and the hint to the control and marks it invalid", () => {
    render(
      <Field label="אימייל" id="email" error="נא להזין כתובת תקינה" hint="לא נשתף אותה">
        <input id="email" name="email" />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "אימייל" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAttribute("aria-describedby", "email-error email-hint");
    expect(input).toHaveAccessibleDescription("נא להזין כתובת תקינה לא נשתף אותה");
  });

  it("keeps the control's own description ids first", () => {
    render(
      <Field label="טלפון" id="phone" error="מספר לא תקין">
        <input id="phone" aria-describedby="phone-format" />
      </Field>,
    );
    expect(screen.getByRole("textbox")).toHaveAttribute(
      "aria-describedby",
      "phone-format phone-error",
    );
  });

  it("without an error, describes by the hint only and leaves aria-invalid to the control", () => {
    render(
      <Field label="אימייל" id="email" hint="לא נשתף אותה">
        <input id="email" aria-invalid={false} />
      </Field>,
    );
    const input = screen.getByRole("textbox");
    expect(input).toHaveAttribute("aria-describedby", "email-hint");
    expect(input).toHaveAttribute("aria-invalid", "false");
  });

  it("sets aria-required when the field is required and the control is not", () => {
    render(
      <>
        <Field label="טלפון" id="phone" required>
          <input id="phone" />
        </Field>
        <Field label="שם" id="name" required>
          <input id="name" required />
        </Field>
      </>,
    );
    expect(screen.getByRole("textbox", { name: "טלפון" })).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("textbox", { name: "שם" })).not.toHaveAttribute("aria-required");
    expect(screen.getByRole("textbox", { name: "שם" })).toBeRequired();
  });

  it("keeps the error region mounted and polite, so a new error is announced", () => {
    function Harness() {
      const [error, setError] = useState<string | undefined>();
      return (
        <>
          <Field label="שם מלא" id="full_name" error={error}>
            <input id="full_name" />
          </Field>
          <button type="button" onClick={() => setError("שם מלא נדרש")}>
            בדיקה
          </button>
        </>
      );
    }
    const { container } = render(<Harness />);
    const region = container.querySelector("#full_name-error");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();

    fireEvent.click(screen.getByRole("button"));
    // Same node: the text arrived inside a region that was already there.
    expect(container.querySelector("#full_name-error")).toBe(region);
    expect(region).toHaveTextContent("שם מלא נדרש");
  });

  it("sets data-field from the control's name when neither name nor id is given", () => {
    const { container } = render(
      <Field label="שם החברה">
        <input name="companyName" />
      </Field>,
    );
    expect(container.querySelector("[data-field='companyName']")).not.toBeNull();
  });
});

describe("Field without an id (wrapping label)", () => {
  it("keeps the error and hint out of the control's name and links them", () => {
    render(
      <Field label="אימייל" error="כתובת לא תקינה" hint="לעדכונים בלבד">
        <input name="email" />
      </Field>,
    );
    const input = screen.getByRole("textbox", { name: "אימייל" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("כתובת לא תקינה לעדכונים בלבד");
  });

  it("doesn't pass ARIA props to a component child", () => {
    function Readonly(props: Record<string, unknown>) {
      return <span data-testid="ro" data-props={Object.keys(props).join(",")} />;
    }
    render(
      <Field label="מספר חברה" error="שגיאה">
        <Readonly />
      </Field>,
    );
    expect(screen.getByTestId("ro")).toHaveAttribute("data-props", "");
  });
});
