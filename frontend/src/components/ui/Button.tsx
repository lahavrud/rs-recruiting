import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

type Variant =
  | "primary"
  | "ghost"
  | "ghost-dim"
  | "ghost-danger"
  | "danger"
  | "success"
  | "quiet"
  | "outline"
  | "link"
  | "confirmed";
/** `control` and `control-sm` are the two control heights (46px, 40px); `icon` is a square 40px. */
type Size = "xs" | "sm" | "md" | "lg" | "control" | "control-sm" | "icon";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

const variantCls: Record<Variant, string> = {
  primary:
    // Disabled is a neutral fill, not faded copper: brown-on-brown text read ~2:1.
    "bg-action font-medium text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-action-off disabled:text-on-action-off disabled:hover:bg-action-off",
  ghost:
    "border border-white/20 text-white/60 hover:border-white/40 hover:text-white/90 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-dim":
    "border border-white/20 text-white/60 hover:border-transparent hover:bg-white/6 hover:text-white/50 disabled:cursor-not-allowed disabled:opacity-60",
  "ghost-danger":
    "border border-white/10 text-white/50 hover:border-danger/50 hover:text-danger disabled:cursor-not-allowed disabled:opacity-40",
  danger:
    "border border-danger/40 text-danger hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-50",
  success:
    "bg-success/15 font-medium text-success hover:bg-success/25 disabled:cursor-not-allowed disabled:opacity-50",
  // Roles, painted with semantic tokens (a theme scope remaps them; see index.css).
  quiet: "text-fg-muted hover:bg-wash-hover hover:text-fg disabled:cursor-default",
  outline: "border border-fg/20 text-fg hover:bg-wash-hover disabled:cursor-default",
  link: "text-fg underline decoration-fg/30 underline-offset-4 hover:bg-wash-hover disabled:cursor-default",
  confirmed: "bg-action/75 font-medium text-on-action disabled:cursor-default",
};

const sizeCls: Record<Size, string> = {
  xs: "px-2 py-1 text-[11px]",
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-sm",
  lg: "px-6 py-2.5 text-sm",
  control: "h-[46px] px-5 text-[15px]",
  "control-sm": "h-10 px-3 text-[15px]",
  icon: "size-10",
};

export default function Button({
  variant = "primary",
  size = "md",
  className = "",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center rounded-sm outline-offset-2 transition ${variantCls[variant]} ${sizeCls[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
