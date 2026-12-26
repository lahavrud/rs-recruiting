import type { PaneEdges } from "../cvScrollUtils";

const FADE =
  "pointer-events-none absolute from-surface to-transparent transition-opacity duration-150";
const shown = (on: boolean) => (on ? "opacity-100" : "opacity-0");

/**
 * Soft fades, in the sheet's colour, on the edges of the CV pane that have more CV beyond them: the
 * bottom until the end is reached, and the sides when a zoomed sheet scrolls sideways. Laid over the
 * pane's visible area only (never its scrollbars), and they take no clicks or scrolls.
 */
export default function PaneFades({ edges }: { edges: PaneEdges }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0"
      style={{ left: edges.left, width: edges.width, height: edges.height }}
    >
      <div
        data-testid="cv-fade-bottom"
        data-visible={edges.below}
        className={`${FADE} inset-x-0 bottom-0 h-12 bg-linear-to-t ${shown(edges.below)}`}
      />
      <div
        data-testid="cv-fade-start"
        data-visible={edges.start}
        className={`${FADE} inset-y-0 start-0 w-10 ltr:bg-linear-to-r rtl:bg-linear-to-l ${shown(edges.start)}`}
      />
      <div
        data-testid="cv-fade-end"
        data-visible={edges.end}
        className={`${FADE} inset-y-0 end-0 w-10 ltr:bg-linear-to-l rtl:bg-linear-to-r ${shown(edges.end)}`}
      />
    </div>
  );
}
