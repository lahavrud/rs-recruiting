import {
  cloneElement,
  isValidElement,
  useId,
  type ReactElement,
  type ReactNode,
} from "react";

import { useTranslation } from "react-i18next";

import { fieldErrorId, fieldHintId, joinDescribedBy } from "./fieldA11y";
import FieldError from "./FieldError";

interface FieldProps {
  label: string;
  /**
   * When set, renders as `<div>` wrapper with explicit `<label htmlFor={id}>`.
   * Use for inputs that need an explicit id (autocomplete, ARIA, or complex
   * children where wrapping in `<label>` would break semantics).
   *
   * When omitted, renders a `<label>` that implicitly associates with its
   * single descendant input.
   */
  id?: string;
  /**
   * Maps to `data-field` for `focusFirstError` lookups. Falls back to `id`,
   * then to the child control's `name`.
   */
  name?: string;
  /** Spans two columns in a `sm:grid-cols-2` layout. */
  full?: boolean;
  required?: boolean;
  optional?: boolean;
  /** Inline validation error shown below the field. */
  error?: string;
  /** Subtle hint shown below the field. */
  hint?: string;
  className?: string;
  children: ReactNode;
}

type ControlProps = {
  name?: string;
  required?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "true" | "false";
  "aria-required"?: boolean | "true" | "false";
};

/**
 * Canonical form field wrapper — label, optional/required adornment, error,
 * and hint. Tag switches between `<div>` + explicit `htmlFor` (when `id` is
 * set) and a wrapping `<label>` (implicit association).
 *
 * When the child is a single DOM control (`<input>`, `<textarea>`,
 * `<select>`), Field wires it to the text below it: `aria-describedby` points
 * at the error and the hint, `aria-invalid` is set while there is an error,
 * and `aria-required` while the field is required but the control has no
 * native `required`. The error sits in a polite live region (`FieldError`),
 * outside the label, so it is announced when it appears and is not read as
 * part of the control's name.
 */
export default function Field({
  label,
  id,
  name,
  full,
  required,
  optional,
  error,
  hint,
  className,
  children,
}: FieldProps) {
  const { t } = useTranslation(['common', 'sm']);
  const autoId = useId();
  const baseId = id ?? autoId;
  const errorId = fieldErrorId(baseId);
  const hintId = fieldHintId(baseId);

  const control =
    isValidElement<ControlProps>(children) && typeof children.type === "string"
      ? (children as ReactElement<ControlProps>)
      : null;
  const dataField = name ?? id ?? control?.props.name;
  const colSpanCls = full ? "sm:col-span-2" : "";
  const wrapperCls = `${colSpanCls} ${className ?? ""}`.trim() || undefined;

  const wiredChildren = control
    ? cloneElement(control, {
        "aria-describedby": joinDescribedBy(
          control.props["aria-describedby"],
          error && errorId,
          hint && hintId,
        ),
        "aria-invalid": error ? true : control.props["aria-invalid"],
        "aria-required":
          required && !control.props.required ? true : control.props["aria-required"],
      })
    : children;

  const labelRow = (
    <>
      <span>{label}</span>
      {/* The control carries `required`/`aria-required`; the star is for sight. */}
      {required && <span aria-hidden="true" className="text-copper/80">*</span>}
      {optional && (
        <span className="text-(length:--fs-tag) text-(--field-hint)">({t("common:optional")})</span>
      )}
    </>
  );

  if (id !== undefined) {
    return (
      <div data-field={dataField} className={wrapperCls}>
        <label
          htmlFor={id}
          className="flex items-center gap-1.5 text-xs text-(--field-label) sm:text-sm"
        >
          {labelRow}
        </label>
        <div className="mt-1.5">{wiredChildren}</div>
        <FieldError id={errorId} error={error} />
        {hint && (
          <p id={hintId} className="mt-1 text-(length:--fs-label) text-(--field-hint)">
            {hint}
          </p>
        )}
      </div>
    );
  }

  return (
    <div data-field={dataField} className={`block ${wrapperCls ?? ""}`.trim()}>
      <label className="block">
        <span className="flex items-center gap-1.5 text-xs text-(--field-label)">
          {labelRow}
        </span>
        <span className="mt-1 block">{wiredChildren}</span>
      </label>
      <FieldError id={errorId} error={error} />
      {hint && (
        <span id={hintId} className="mt-1 block text-(length:--fs-label) text-(--field-hint)">
          {hint}
        </span>
      )}
    </div>
  );
}
