import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

import { buttonClass, type ButtonSize, type ButtonVariant } from "./interaction";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * A request is in flight: the button stays in its variant's colours with the label dimmed,
   * ignores clicks, and says so to assistive tech. Prefer it to `disabled`, which paints the
   * neutral disabled look (and drops focus).
   */
  pending?: boolean;
  /**
   * Nothing to do right now (a Save on a clean form): the variant's inactive look, announced as
   * unavailable (`aria-disabled`), clicks and Enter/Space ignored, and focus kept. Never `disabled`,
   * which would drop focus to <body> when it turns on under the user. Not `pending`: that keeps
   * the variant's full look, so the two are separate attributes (`data-inactive`, `data-pending`).
   */
  inactive?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  pending,
  inactive,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${buttonClass({ variant, size })} ${className}`}
      {...props}
      onClick={(e) => {
        if (pending || inactive) e.preventDefault();
        else onClick?.(e);
      }}
      {...(inactive ? { "data-inactive": "", "aria-disabled": true } : {})}
      {...(pending ? { "data-pending": "", "aria-disabled": true, "aria-busy": true } : {})}
    >
      {pending === undefined ? (
        children
      ) : (
        <span className={`inline-flex items-center gap-2 transition-opacity ${pending ? "opacity-45" : ""}`}>{children}</span>
      )}
    </button>
  );
}
