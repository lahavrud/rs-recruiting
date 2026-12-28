import { useRef } from "react";

import { useTranslation } from "react-i18next";

import Icon from "@/components/ui/Icon";
import { interactive } from "@/design/interactive";

// The field's own direction follows what is typed (see `dir` below), while the app is RTL-only
// (index.html). Logical classes would follow the field and move the text and the clear button's
// room whenever a query turns LTR, so these are physical on purpose (the magnifier sits at the right, the clear button at the left).
// eslint-disable-next-line no-restricted-syntax
const PIN_RIGHT = "text-right";
// eslint-disable-next-line no-restricted-syntax
const ICON_ROOM = "pr-10";
// eslint-disable-next-line no-restricted-syntax
const END_ROOM = "pl-3";
// eslint-disable-next-line no-restricted-syntax
const CLEAR_ROOM = "pl-10";
// eslint-disable-next-line no-restricted-syntax
const CLEAR_SPOT = "left-1";

interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  /** The field's name, read by assistive tech ("חיפוש מועמד"). */
  label: string;
  placeholder?: string;
  /** Id of a hint under the field (what can be typed), linked as its description. */
  describedBy?: string;
  /** The longest text the field takes (a paste is cut there): the API's cap on the search. */
  maxLength?: number;
  className?: string;
}

/**
 * The admin's list search: a 40px field with a magnifier, quiet (visible, not copper) focus ring
 * and a clear button once something is typed. Controlled: the page owns the value (and decides
 * how it reaches the URL). Unlike the sidebar's person search it narrows a list, so it has no
 * `/` shortcut.
 */
export default function SearchField({ value, onChange, label, placeholder, describedBy, maxLength, className = "" }: SearchFieldProps) {
  const { t } = useTranslation("common");
  const inputRef = useRef<HTMLInputElement>(null);
  const hasValue = value.length > 0;
  // dir="auto" only with text: an empty one resolves to LTR and would put the Hebrew placeholder
  // on the left. It makes "+972 50 123 4567" read left to right, not scrambled.
  return (
    <div className={`relative ${className}`}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-fg-muted">
        <Icon name="search" size="sm" />
      </span>
      <input
        ref={inputRef}
        type="search"
        dir={hasValue ? "auto" : undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={maxLength}
        placeholder={placeholder}
        aria-label={label}
        aria-describedby={describedBy}
        className={`block h-control-sm w-full rounded-control border border-(--input-border) bg-surface-sunken text-body text-fg ${PIN_RIGHT} ${ICON_ROOM} ${hasValue ? CLEAR_ROOM : END_ROOM} placeholder:text-placeholder focus-visible:border-(--input-focus-border) focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none`}
      />
      {hasValue && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          aria-label={t("common:clear")}
          className={`absolute inset-y-0 ${CLEAR_SPOT} my-auto inline-flex size-8 items-center justify-center rounded-control ${interactive.icon}`}
        >
          <Icon name="close" size="sm" />
        </button>
      )}
    </div>
  );
}
