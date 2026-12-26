import { createLucideIcon } from "lucide-react";

/**
 * WhatsApp's mark as a line glyph (lucide has no brand icons). Drawn on the same 24 grid as lucide,
 * so it takes the same props and the 1.5 stroke `Icon` gives every glyph.
 */
const WhatsApp = createLucideIcon("whatsapp", [
  ["path", { d: "M3.5 20.5l1.4-4.1A8.6 8.6 0 1 1 8 19.3l-4.5 1.2", key: "bubble" }],
  [
    "path",
    { d: "M9 9.2c.2 2.6 2.9 5.2 5.6 5.6l1.2-1.4-1.8-1-1 .8c-1-.4-2-1.4-2.4-2.4l.8-1-1-1.8L9 9.2", key: "handset" },
  ],
]);

export default WhatsApp;
