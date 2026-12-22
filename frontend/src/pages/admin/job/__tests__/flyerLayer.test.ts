import { describe, expect, it } from "vitest";

import { flyerLayer } from "../flyerLayer";

const HEADER = { top: 200, left: 0, width: 300, height: 48 };
const SLOT = { top: 260, left: 0, width: 300, height: 44 };
const flyer = (top: number) => ({ top, left: 0, width: 300, height: 44 });

describe("flyerLayer", () => {
  it("flies above while it is clear of the header", () => {
    expect(flyerLayer(flyer(100), HEADER, SLOT)).toBe("above");
    expect(flyerLayer(flyer(155), HEADER, SLOT)).toBe("above"); // bottom edge at 199: one px short
  });

  it("goes under as soon as its bottom edge overlaps the header, before its top reaches it", () => {
    expect(flyerLayer(flyer(157), HEADER, SLOT)).toBe("under");
    expect(flyerLayer(flyer(190), HEADER, SLOT)).toBe("under");
  });

  it("stays under once past the header", () => {
    expect(flyerLayer(flyer(250), HEADER, SLOT)).toBe("under");
  });

  it("does not count a header beside it (no horizontal overlap)", () => {
    expect(flyerLayer(flyer(180), { ...HEADER, left: 400 }, SLOT)).toBe("above");
  });

  it("with no header, drops when next to the slot", () => {
    expect(flyerLayer(flyer(100), null, SLOT)).toBe("above");
    expect(flyerLayer(flyer(255), null, SLOT)).toBe("under");
  });
});
