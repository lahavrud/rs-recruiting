export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** A flyer this close to its slot (px) and with no header to pass under is "arrived". */
const NEAR_SLOT_PX = 10;

/**
 * Which layer the travelling name is on. It flies above the lists, and goes
 * under the destination stage's header as soon as it overlaps that header at
 * all (not when its top edge reaches the header's top, which left it covering
 * the header's label for a frame). With no header to pass under, it drops
 * once it is next to its slot.
 */
export function flyerLayer(flyer: Box, header: Box | null, slot: Box): "above" | "under" {
  if (header) {
    const overlaps =
      flyer.top < header.top + header.height &&
      flyer.top + flyer.height > header.top &&
      flyer.left < header.left + header.width &&
      flyer.left + flyer.width > header.left;
    return overlaps ? "under" : flyer.top >= header.top ? "under" : "above";
  }
  return Math.abs(slot.top - flyer.top) < NEAR_SLOT_PX ? "under" : "above";
}
