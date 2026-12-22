import { createLucideIcon } from "lucide-react";

/**
 * LinkedIn's mark as a line glyph (lucide has no brand icons). Drawn on the same 24 grid as lucide,
 * so it takes the same props and the 1.5 stroke `Icon` gives every glyph.
 */
const LinkedIn = createLucideIcon("linkedin", [
  ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2", key: "frame" }],
  ["path", { d: "M8 10.5V16M8 7.6v.01M12 16v-5.5M16 16v-3.2a2.3 2.3 0 0 0-4-1.6", key: "in" }],
]);

export default LinkedIn;
