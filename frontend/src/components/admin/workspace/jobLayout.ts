/**
 * The job page's layout classes, shared by the page and the route fallback that
 * stands in for it while its chunk loads, so the skeleton cannot drift from the
 * real layout.
 */
/** Two columns from `wide:` up (stages | desk), one stacked area below. */
export const JOB_GRID_CLS =
  "flex min-h-0 flex-1 flex-col wide:grid wide:grid-cols-[320px_minmax(0,1fr)] wide:gap-8";
/** The stages column's own surface (wide only). */
export const JOB_ASIDE_SURFACE_CLS =
  "wide:rounded-container wide:bg-surface-panel wide:p-3.5";
/**
 * The scrolling area of the candidate's page. Below wide it bleeds 12px, as the stages column does.
 * A size container (`desk`), so what sits on it (the CV's margin button) responds to the desk's
 * own width, not the viewport's.
 * `relative`: the desk is the containing block of everything absolute on it. A size container
 * is not one, and `overflow` alone does not make one, so an `sr-only` element (absolute) with no
 * positioned ancestor inside the desk was placed against the viewport at its spot down the
 * candidate's page: it stretched the document, and the wheel on the desk scrolled the whole
 * shell (header and rail) away, by ~240px for a candidate with no notes (the notes heading).
 */
export const JOB_DESK_CLS = "@container/desk relative min-h-0 flex-1 max-wide:-mx-3";
/**
 * Everything on the desk sits in this, which fills the desk's width. Its
 * padding is the room for the page's bleeds (the pinned decision's -mx-4, the
 * record links' -mx-3, the hover washes), and it clips sideways at its own
 * edge, which is the desk's: the next candidate slides in 8px from the end
 * side and carries those bleeds past the padding, which scrolled the desk
 * sideways for the length of the slide. `clip`, not `hidden`: it is no scroll
 * container, so the decision stays sticky to the desk.
 */
export const JOB_DESK_INNER_CLS = "overflow-x-clip px-3 wide:px-4";
