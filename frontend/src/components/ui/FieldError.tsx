/**
 * A field's error text, inside a polite live region.
 *
 * The region stays mounted while there is no error: a screen reader reads a
 * live region's *changes*, and a region inserted together with its text is
 * often not read at all. Field errors are polite, not `role="alert"`: a
 * submit can raise several at once and each alert would cut off the last,
 * and the submit also moves focus to the first invalid control, which reads
 * its error through `aria-describedby`. Form-level failures (a refused
 * submit, a server error) keep `role="alert"`.
 *
 * Empty, the region is taken out of the flow (`empty:absolute`) instead of
 * hidden, so it adds no gap to a `space-y-*` stack and is still in the
 * accessibility tree when the text arrives.
 */
export default function FieldError({
  id,
  error,
  className = "mt-1 text-xs text-destructive",
}: {
  id: string;
  error: string | null | undefined;
  /** Classes of the message itself (margin, size, colour). */
  className?: string;
}) {
  return (
    <span id={id} aria-live="polite" className="block empty:absolute">
      {error ? <span className={`block ${className}`}>{error}</span> : null}
    </span>
  );
}
