import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import { useDebounce } from "@/hooks/useDebounce";
import { INPUT_CLS } from "@/styles/forms";

// Physical sides on purpose, so the layer guard's logical-sides rule is off for
// these three: the input's own direction follows what is typed (see the dir
// note in the component), while the app is RTL-only (index.html). Logical
// classes would follow the input and move the text and the clear button's room
// whenever a query turns LTR.
// eslint-disable-next-line no-restricted-syntax
const PIN_RIGHT = "text-right";
// eslint-disable-next-line no-restricted-syntax
const CLEAR_ROOM = "pl-9";
// eslint-disable-next-line no-restricted-syntax
const CLEAR_SPOT = "left-2";

interface SearchInputProps {
  /** Initial value, used only for uncontrolled internal state. */
  initialValue?: string;
  /** Controlled value. When provided, debounce is bypassed and onChange fires synchronously. */
  value?: string;
  /** Fired with the debounced value (or synchronously when controlled). */
  onChange: (value: string) => void;
  /** Override the default Hebrew placeholder. */
  placeholder?: string;
  /** Override the debounce delay in ms. Default: 300. */
  delay?: number;
  /** Disable the global `/` keyboard shortcut. */
  isShortcutDisabled?: boolean;
  /** Show a clear (X) button on the trailing side when the input has a value. */
  isClearable?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Search box with built-in debounce and a global `/` keyboard shortcut to
 * focus. Keeps internal state and only fires `onChange` after the user
 * stops typing.
 */
export default function SearchInput({
  initialValue = "",
  value: controlledValue,
  onChange,
  placeholder,
  delay = 300,
  isShortcutDisabled = false,
  isClearable = false,
  className = "",
  ariaLabel,
}: SearchInputProps) {
  const { t } = useTranslation(['common', 'http']);
  const isControlled = controlledValue !== undefined;
  const [internal, setInternal] = useState(initialValue);
  const value = isControlled ? controlledValue : internal;
  const debounced = useDebounce(internal, delay);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isControlled) return;
    onChange(debounced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, isControlled]);

  useEffect(() => {
    if (isShortcutDisabled) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isShortcutDisabled]);

  const handleClear = () => {
    if (isControlled) {
      onChange("");
    } else {
      setInternal("");
    }
    inputRef.current?.focus();
  };

  const isShowingClear = isClearable && value.length > 0;
  // Hide native webkit search clear button so our custom X is the only one.
  const noNativeClear =
    "[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none";

  // dir="auto": the typed text sets the direction, so "+972 50 123 4567" reads
  // left to right instead of "4567 123 50 972+". Only with text: an empty
  // dir="auto" input resolves to LTR (Chromium and Firefox), which would put
  // the Hebrew placeholder on the left. dir also sets the alignment, so
  // PIN_RIGHT pins the text where typing began (a first digit would otherwise
  // throw it across the field), and the clear button's room is on the physical
  // left: the app is RTL-only (index.html), so neither may follow the input's
  // own start/end.
  const input = (
    <input
      ref={inputRef}
      type="search"
      dir={value ? "auto" : undefined}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        if (isControlled) {
          onChange(next);
        } else {
          setInternal(next);
        }
      }}
      placeholder={placeholder ?? t("common:searchPlaceholder")}
      aria-label={ariaLabel ?? t("common:search")}
      className={`${INPUT_CLS} ${PIN_RIGHT} ${noNativeClear} ${isShowingClear ? CLEAR_ROOM : ""} ${className}`}
    />
  );

  if (!isClearable) return input;

  return (
    <div className="relative">
      {input}
      {isShowingClear && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={handleClear}
          aria-label={t("common:clear")}
          className={`absolute inset-y-0 ${CLEAR_SPOT} my-auto inline-flex size-6 items-center justify-center rounded-full text-white/45 transition hover:bg-white/8 hover:text-white/85`}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 16 16"
            fill="currentColor"
            className="size-3.5"
            aria-hidden="true"
          >
            <path d="M3.28 2.22a.75.75 0 0 0-1.06 1.06L6.94 8l-4.72 4.72a.75.75 0 1 0 1.06 1.06L8 9.06l4.72 4.72a.75.75 0 1 0 1.06-1.06L9.06 8l4.72-4.72a.75.75 0 0 0-1.06-1.06L8 6.94 3.28 2.22Z" />
          </svg>
        </button>
      )}
    </div>
  );
}
