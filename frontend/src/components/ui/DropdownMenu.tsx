import { useRef, useState, type ReactNode } from "react";

import * as RadixDropdown from "@radix-ui/react-dropdown-menu";

import Icon from "@/components/ui/Icon";
import { useOutsidePressCloses } from "@/components/ui/useOutsidePressCloses";

interface DropdownMenuProps {
  trigger: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  align?: "start" | "center" | "end";
  /** Extra classes for the content panel: a width to match a trigger, a height to scroll. */
  contentClassName?: string;
}

const COLLISION_PADDING_PX = 8;

/**
 * Standardized dropdown menu around Radix DropdownMenu, painted with the semantic tokens
 * (the admin theme maps them to its warm values). Compose by rendering `<DropdownMenuItem>`
 * elements, or a `<DropdownMenuRadioGroup>` of `<DropdownMenuRadioItem>` for a choice.
 */
export default function DropdownMenu({
  trigger,
  children,
  ariaLabel,
  align = "end",
  contentClassName = "min-w-[12rem]",
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  // An outside press only closes, as a modal menu's did: it must not also act on what it lands on.
  useOutsidePressCloses(open, [triggerRef, contentRef], () => setOpen(false));
  return (
    // Not modal: a modal Radix menu sets aria-hidden on #root while it is open, and axe
    // reports that as `aria-hidden-focus` (serious): the page's focusable controls sit inside
    // an aria-hidden region with no modal dialog to excuse it. A menu isn't a dialog (WAI-ARIA
    // menu button): Escape, an outside press, picking an item or focus leaving still close it,
    // Tab stays in it, and focus goes back to the trigger. The page still scrolls under it.
    <RadixDropdown.Root modal={false} open={open} onOpenChange={setOpen}>
      <RadixDropdown.Trigger ref={triggerRef} asChild aria-label={ariaLabel}>
        {trigger}
      </RadixDropdown.Trigger>
      <RadixDropdown.Portal>
        <RadixDropdown.Content
          ref={contentRef}
          align={align}
          sideOffset={6}
          // Shifted inward when it would cross the screen, it keeps a margin instead of touching the edge.
          collisionPadding={COLLISION_PADDING_PX}
          className={`z-50 rounded-container border border-line-strong bg-surface-raised p-1 text-small text-fg shadow-admin-pop ${contentClassName}`}
        >
          {children}
        </RadixDropdown.Content>
      </RadixDropdown.Portal>
    </RadixDropdown.Root>
  );
}

interface ItemProps {
  children: ReactNode;
  onSelect: () => void;
  variant?: "default" | "danger";
  disabled?: boolean;
}

const ITEM_CLS =
  "flex min-h-control-sm cursor-pointer select-none items-center rounded-control px-3 py-2 outline-none " +
  "data-[highlighted]:bg-wash-hover data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50";

export function DropdownMenuItem({ children, onSelect, variant = "default", disabled }: ItemProps) {
  return (
    <RadixDropdown.Item
      disabled={disabled}
      onSelect={onSelect}
      className={`${ITEM_CLS} ${variant === "danger" ? "text-destructive" : "text-fg"}`}
    >
      {children}
    </RadixDropdown.Item>
  );
}

/** A single choice among options: the checked one is announced as such (menuitemradio). */
export function DropdownMenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <RadixDropdown.RadioGroup value={value} onValueChange={onValueChange}>
      {children}
    </RadixDropdown.RadioGroup>
  );
}

export function DropdownMenuRadioItem({ value, children }: { value: string; children: ReactNode }) {
  return (
    <RadixDropdown.RadioItem value={value} className={`${ITEM_CLS} gap-2 text-fg data-[state=checked]:font-medium`}>
      <span aria-hidden="true" className="w-4 shrink-0">
        <RadixDropdown.ItemIndicator>
          <Icon name="check" size="sm" />
        </RadixDropdown.ItemIndicator>
      </span>
      {children}
    </RadixDropdown.RadioItem>
  );
}

export function DropdownMenuSeparator() {
  return <RadixDropdown.Separator className="my-1 h-px bg-line" />;
}
