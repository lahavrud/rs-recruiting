import { type TextareaHTMLAttributes, useEffect, useRef } from "react";

type AriaProps = Pick<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "aria-label" | "aria-describedby" | "aria-invalid"
>;

/**
 * Textarea that auto-grows with its content. Mobile users can't drag the
 * native resize handle, so the box expands as they type instead.
 */
export default function AutoGrowTextarea({
  value,
  onChange,
  className,
  minRows = 4,
  placeholder,
  id,
  ...aria
}: AriaProps & {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  minRows?: number;
  placeholder?: string;
  id?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={minRows}
      placeholder={placeholder}
      {...aria}
      className={`${className ?? ""} resize-none overflow-hidden`}
    />
  );
}
