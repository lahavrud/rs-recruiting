import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

import { buttonClass, type ButtonSize, type ButtonVariant } from "./buttonStyles";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /**
   * A request is in flight: the button stays in its variant's colours with the label dimmed,
   * ignores clicks, and says so to assistive tech. Prefer it to `disabled`, which paints the
   * neutral disabled look (and drops focus).
   */
  pending?: boolean;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  pending,
  children,
  onClick,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`${buttonClass({ variant, size })} ${className}`}
      {...props}
      onClick={(e) => {
        if (pending) e.preventDefault();
        else onClick?.(e);
      }}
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
