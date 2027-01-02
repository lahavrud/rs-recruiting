/** Four faint lines in the shape of a page header, on the paper; no spinner. Fades as the page fades in. */
export default function CvLoadingCue({ visible }: { visible: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-testid="cv-cue"
      data-visible={visible}
      className={`pointer-events-none absolute inset-0 space-y-3 px-10 pt-12 transition-opacity duration-150 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      <div className="h-5 w-2/5 rounded-sm bg-fg/10" />
      <div className="h-3 w-3/5 rounded-sm bg-fg/8" />
      <div className="h-3 w-4/5 rounded-sm bg-fg/8" />
      <div className="h-3 w-2/3 rounded-sm bg-fg/8" />
    </div>
  );
}
