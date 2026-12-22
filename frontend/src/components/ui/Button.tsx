import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

type Variant =
  | "primary"
  | "ghost"
  | "ghost-dim"
  | "ghost-danger"
  | "danger"
  | "success"
  | "admin-primary"
  | "admin-confirmed"
  | "admin-quiet"
  | "admin-outline"
  | "admin-link";
type Size = "xs" | "sm" | "md" | "lg" | "admin" | "admin-sm";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  children: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

const variantCls: Record<Variant, string> = {
  primary:
    // Disabled is a neutral fill, not faded copper: brown-on-brown text read ~2:1.
    "bg-copper font-medium text-white hover:bg-gold disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/55 disabled:hover:bg-white/10",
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
  // Admin workspace (warm palette): one copper action, quiet and outline for the rest.
  "admin-primary":
    "bg-copper font-medium text-void hover:bg-copper-light disabled:cursor-default",
  "admin-confirmed": "bg-copper/75 font-medium text-void disabled:cursor-default",
  "admin-quiet":
    "text-admin-muted hover:bg-white/6 hover:text-admin-text disabled:cursor-default",
  "admin-outline":
    "border border-white/20 text-admin-text hover:bg-white/8 disabled:cursor-default",
  "admin-link":
    "text-admin-text underline decoration-white/30 underline-offset-4 hover:bg-white/6 disabled:cursor-default",
};

const sizeCls: Record<Size, string> = {
  xs: "px-2 py-1 text-[11px]",
  sm: "px-3 py-1.5 text-sm",
  md: "px-4 py-2 text-sm",
  lg: "px-6 py-2.5 text-sm",
  admin: "h-[46px] px-5 text-[15px]",
  "admin-sm": "h-10 px-3 text-[15px]",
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
