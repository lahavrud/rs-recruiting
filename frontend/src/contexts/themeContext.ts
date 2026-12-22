import { createContext } from "react";

/**
 * The active theme scope (`data-theme`), for primitives that render in a portal
 * and so sit outside the scope's DOM subtree (dialogs). Undefined = the site default.
 */
export const ThemeContext = createContext<string | undefined>(undefined);
