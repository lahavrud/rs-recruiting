import DropdownMenu, { DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@/components/ui/DropdownMenu";
import Icon from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";

export interface Choice {
  value: string;
  label: string;
}

interface ChoiceMenuProps {
  /** What the control chooses ("מיון", "שלב"): shown before the current choice. */
  label: string;
  value: string;
  choices: readonly Choice[];
  onChange: (value: string) => void;
  /** Mark the control as narrowing the list (a choice other than "all") with a wash. */
  isActive?: boolean;
  /** Extra classes for the menu panel (a height to scroll, a width). */
  menuClassName?: string;
}

/**
 * A single choice among a few, as a menu: the trigger reads "label: current choice" (so the
 * visible text is the accessible name, WCAG 2.5.3, and the current value is announced), the
 * menu is a radio group (the checked option is announced as such), 40px high and quiet.
 * A themed menu, not a native `<select>`, whose OS picker breaks the dark UI on a phone.
 */
export default function ChoiceMenu({ label, value, choices, onChange, isActive, menuClassName = "" }: ChoiceMenuProps) {
  const current = choices.find((c) => c.value === value) ?? choices[0];
  return (
    <DropdownMenu
      align="start"
      contentClassName={`min-w-[var(--radix-dropdown-menu-trigger-width)] max-h-[min(22rem,60vh)] overflow-y-auto ${menuClassName}`}
      trigger={
        <button
          type="button"
          className={`${buttonClass({ variant: "outline", size: "control-sm" })} max-w-full justify-between gap-2 ${isActive ? "bg-wash-selected" : ""}`}
        >
          <span className="truncate">
            <span className="text-fg-muted">{label}:</span> {current?.label}
          </span>
          <Icon name="chevron-down" size="sm" />
        </button>
      }
    >
      <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
        {choices.map((choice) => (
          <DropdownMenuRadioItem key={choice.value} value={choice.value}>
            {choice.label}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );
}
