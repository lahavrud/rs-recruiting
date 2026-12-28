import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Logo from "@/components/ui/Logo";

describe("admin names", () => {
  it("gives the logo no name of its own next to the visible name", () => {
    render(
      <a href="/">
        <Logo isDecorative />
        RS Recruiting
      </a>,
    );
    expect(screen.getByRole("link")).toHaveAccessibleName("RS Recruiting");
    render(<Logo />);
    expect(screen.getByRole("img", { name: "RS Recruiting" })).toBeInTheDocument();
  });
});
