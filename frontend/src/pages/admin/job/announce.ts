import { createContext, useContext } from "react";

/**
 * Says something to a screen reader through the job page's one live region.
 * The region belongs to the page, not to the candidate: a candidate's page
 * fades out (and unmounts) moments after a move, and some screen readers drop
 * text from a live region that is removed. An empty string clears the region.
 */
export const AnnounceContext = createContext<(message: string) => void>(() => undefined);

export function useAnnounce() {
  return useContext(AnnounceContext);
}
