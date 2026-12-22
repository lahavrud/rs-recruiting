import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import "@/i18n";
import { PublicHeader } from "@/components/layout/AppShell";
import { AuthContext, type AuthContextType } from "@/contexts/AuthContext";

const anonymous = {
  user: null,
  isAuthenticated: false,
  isInitializing: false,
  isLoggingOut: false,
  logout: () => {},
} as unknown as AuthContextType;

// #941's rename turned the CSS keywords "solid" and "transparent" inside these
// inline styles into "isSolid"/"isTransparent". The browser dropped the invalid
// declarations, so the public header lost its border (and its solid background
// on scroll) without any error. jsdom drops invalid values the same way.
describe("PublicHeader inline styles", () => {
  it("keeps a valid bottom border when solid", () => {
    const { container } = render(
      <MemoryRouter>
        <AuthContext.Provider value={anonymous}>
          <PublicHeader />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    const header = container.querySelector("header") as HTMLElement;
    expect(header.style.borderBottom).toContain("solid");
  });
});
