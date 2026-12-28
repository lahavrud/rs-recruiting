import { render, waitFor } from "@testing-library/react";
import { HelmetProvider } from "react-helmet-async";
import { describe, expect, it } from "vitest";

import SeoHead from "./SeoHead";

const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute("content");

function renderHead(props: { noIndex?: boolean; follow?: boolean }) {
  render(
    <HelmetProvider>
      <SeoHead title="x" description="y" {...props} />
    </HelmetProvider>,
  );
}

describe("SeoHead robots", () => {
  it("noindex,nofollow by default and noindex,follow for an empty hub", async () => {
    renderHead({ noIndex: true });
    await waitFor(() => expect(robots()).toBe("noindex,nofollow"));
  });

  it("follow keeps the links crawlable", async () => {
    renderHead({ noIndex: true, follow: true });
    await waitFor(() => expect(robots()).toBe("noindex,follow"));
  });
});
