import type { CSSProperties, ReactNode } from "react";

type Size = "sm" | "md";
/** `copper-light`: on a raised surface, where 10px copper falls just under 4.5:1. */
type Color = "copper" | "copper-light" | "gold" | "nickel" | "danger";

const sizeCls: Record<Size, string> = {
  sm: "text-(length:--fs-tag)",
  md: "text-(length:--fs-label)",
};

const colorMap: Record<Color, string> = {
  copper: "text-copper",
  "copper-light": "text-copper-light",
  gold: "text-gold",
  nickel: "text-nickel",
  danger: "text-danger",
};

export default function Eyebrow({
  children,
  size = "sm",
  color = "copper",
  isDim,
  as: Tag = "p",
  htmlFor,
  id,
  tabIndex,
  className,
  style,
}: {
  children: ReactNode;
  size?: Size;
  color?: Color;
  isDim?: boolean;
  /** "h1": the eyebrow is the page title (PageHeader `isPageTitle`); "h2": a section's title. Same look. */
  as?: "p" | "label" | "h1" | "h2";
  htmlFor?: string;
  id?: string;
  /** `-1` for a heading that receives focus on a view change (the apply steps). */
  tabIndex?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const base = colorMap[color];
  // Dim is a token, not the hue at 60% (copper/60 read 2.5:1, WCAG 1.4.3): copper on
  // the site, where an eyebrow is brand; the muted text colour in the admin's form labels.
  const colorCls = isDim ? "text-eyebrow-dim" : base;
  const cls = `${sizeCls[size]} font-semibold uppercase tracking-widest ${colorCls}${className ? ` ${className}` : ""}`;
  if (Tag === "label") {
    return <label htmlFor={htmlFor} className={cls} style={style}>{children}</label>;
  }
  if (Tag === "h1") {
    return <h1 id={id} tabIndex={tabIndex} className={cls} style={style}>{children}</h1>;
  }
  if (Tag === "h2") {
    return <h2 id={id} tabIndex={tabIndex} className={cls} style={style}>{children}</h2>;
  }
  return <p id={id} className={cls} style={style}>{children}</p>;
}
