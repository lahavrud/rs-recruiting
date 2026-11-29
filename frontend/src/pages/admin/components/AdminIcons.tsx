// Inline SVG icons shared by the admin record panels. Hairline strokes,
// currentColor, aria-hidden — matches the brand's minimal feel.

export function IconArrowRight({ className = "size-4" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M3 8 L13 8 M9 4 L13 8 L9 12" />
    </svg>
  );
}
