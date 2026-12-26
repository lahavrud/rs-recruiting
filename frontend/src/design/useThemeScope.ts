import { useLayoutEffect } from "react";

export type ThemeName = "admin";

/**
 * Puts the theme on `<html>` (`data-theme`) while the caller is mounted, and
 * takes it off on unmount or when `theme` changes. On the root, every portal
 * (Radix dialogs and menus, the toaster, the CV overlays) is inside the scope
 * with no code of its own. A layout effect, so the first painted frame of a
 * route already has its theme. `undefined` = the site default (no attribute).
 */
export function useThemeScope(theme: ThemeName | undefined): void {
  useLayoutEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    root.dataset.theme = theme;
    return () => {
      if (root.dataset.theme === theme) delete root.dataset.theme;
    };
  }, [theme]);
}
