import type { ReactNode, Ref } from "react";

interface RailRowProps {
  selected?: boolean;
  onClick: () => void;
  actions?: ReactNode;
  rowRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}

/**
 * Selectable card row shared by every entity rail list (candidates, applications, …) at the 360px master list.
 *
 * The row opens its record, so it is a button, and the open one is `aria-current`
 * (`aria-selected` belongs to options and tabs, not to a plain row). The actions menu
 * sits beside the button, not inside it: a button can't hold another control.
 */
export default function RailRow({
  selected,
  onClick,
  actions,
  rowRef,
  children,
}: RailRowProps) {
  return (
    <div
      ref={rowRef}
      className={`relative rounded-xl border transition ${
        selected
          ? "border-copper/40 bg-card-raised"
          : "border-white/8 bg-card hover:border-white/15"
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        aria-current={selected ? "true" : undefined}
        className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 pe-12 text-start transition active:scale-[0.99] focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-white/35"
      >
        {children}
      </button>
      {actions && <div className="absolute end-1 top-2">{actions}</div>}
    </div>
  );
}
