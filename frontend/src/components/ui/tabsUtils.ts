export type TabKey = "ArrowLeft" | "ArrowRight" | "Home" | "End";

export const tabId = (base: string, id: string) => `${base}-tab-${id}`;
export const panelId = (base: string, id: string) => `${base}-panel-${id}`;

/**
 * The tab a key moves to, by the ARIA tabs pattern: arrows follow what is seen (in RTL the right
 * arrow goes to the previous tab, which sits on the right) and wrap; Home and End jump.
 * Null for any other key.
 */
export function nextTabIndex(key: string, index: number, count: number, rtl: boolean): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const forward = rtl ? key === "ArrowLeft" : key === "ArrowRight";
  return (index + (forward ? 1 : count - 1)) % count;
}
