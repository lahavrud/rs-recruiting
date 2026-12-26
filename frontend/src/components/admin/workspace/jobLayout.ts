/**
 * The job page's layout classes, shared by the page and the route fallback that
 * stands in for it while its chunk loads, so the skeleton cannot drift from the
 * real layout.
 */
/** Two columns from `wide:` up (stages | desk), one stacked area below. */
export const JOB_GRID_CLS = "flex min-h-0 flex-1 flex-col wide:grid wide:grid-cols-[320px_minmax(0,1fr)] wide:gap-8";
/** The stages column's own surface (wide only). */
export const JOB_ASIDE_SURFACE_CLS = "wide:rounded-container wide:bg-admin-panel wide:p-3.5";
/**
 * The scrolling area of the candidate's page. Its padding is the room for the
 * page's bleeds (the pinned decision's -mx-4, the record links' -mx-3, the
 * hover washes): a bleed past the padding is scrollable overflow, and the
 * desk scrolled sideways. Below wide it bleeds 12px and pads it back, as the
 * stages column does.
 */
export const JOB_DESK_CLS = "min-h-0 flex-1 max-wide:-mx-3 max-wide:px-3 wide:px-4";
