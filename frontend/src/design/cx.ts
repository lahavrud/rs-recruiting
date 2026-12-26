/** Joins class names, dropping the falsy ones: `cx("a", on && "b", undefined)` → `"a b"`. */
export function cx(...parts: ReadonlyArray<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
