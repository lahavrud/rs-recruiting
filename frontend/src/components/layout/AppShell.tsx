import { type ReactNode, useState } from "react";

import { useLocation } from "react-router-dom";

import Toaster from "@/components/ui/Toaster";
import { ToastProvider } from "@/contexts/ToastContext";
import { useThemeScope } from "@/design/useThemeScope";
import { useAuth } from "@/hooks/useAuth";
import { MFA_SETUP_PATH } from "@/services/api";

import AdminRouteTransition from "./AdminRouteTransition";
import Header from "./Header";
import PublicShell from "./PublicShell";
import Sidebar from "./Sidebar";
import SkipLink from "./SkipLink";

interface Props {
  children: ReactNode;
}

// Path checks for the "always public shell" set (landing, jobs board,
// articles, about, contact, legal pages, /activate). These pages never make
// sense in the authenticated chrome — a candidate browsing /jobs or reading
// the privacy policy should see the same layout an anonymous visitor sees,
// not their dashboard sidebar.
const PUBLIC_SHELL_PREFIXES = ["/jobs", "/articles"];
const PUBLIC_SHELL_EXACT = new Set([
  "/",
  "/about",
  "/contact",
  "/privacy-policy",
  "/terms",
  "/accessibility",
  "/activate",
]);

function isPublicShellPath(pathname: string): boolean {
  if (PUBLIC_SHELL_EXACT.has(pathname)) return true;
  return PUBLIC_SHELL_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );
}

// The job page is a split pane —
// the rail and the record pane each scroll independently so a long list
// doesn't push the record content (or the rail itself) out of view. `<main>`
// must give them a bounded height instead of being the page's scroll
// container. The old record's address (/admin/applications/:id) shows the
// job page's skeleton until it lands there, so it shares the layout. The
// other admin pages (the candidates list and a person's page included) are plain pages and
// scroll with the page. Only a page that has its own scrolling panes belongs here: <main>
// doesn't scroll for these, so a plain page listed here is cut off at the screen's height.
function isSplitPaneWorkspacePath(pathname: string): boolean {
  return /^\/admin\/(applications|jobs)\/\d+$/.test(pathname);
}

/** A person's page, /admin/candidates/:id. */
function isPersonPath(pathname: string): boolean {
  return /^\/admin\/candidates\/\d+$/.test(pathname);
}

/* ── Shell ───────────────────────────────────────────────────────────────── */
function ShellContent({ children }: Props) {
  const { isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // A route change closes the phone drawer: browser Back left it open over the new page.
  const [sidebarPath, setSidebarPath] = useState(pathname);
  if (sidebarPath !== pathname) {
    setSidebarPath(pathname);
    setIsSidebarOpen(false);
  }
  const isAdminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  // The admin theme sits on <html>, so portals (dialogs, menus, toasts) inherit
  // it. Every signed-in /admin/* route, the bare MFA setup gate included.
  useThemeScope(isAuthenticated && isAdminPath ? "admin" : undefined);

  // Auth pages manage their own full-screen layout.
  if (
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/register-candidate" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    // Reached from an emailed link like /reset-password, and renders its own
    // AuthShell. Without this it inherits whatever shell the auth state implies,
    // so a signed-in candidate confirms deletion inside the dashboard chrome —
    // sidebar, and a "log out" button, wrapped around a full-screen auth card.
    pathname === "/candidate/delete-account" ||
    // The unsubscribe link in a status email: same reasoning, own AuthShell.
    pathname === "/unsubscribe" ||
    // The forced MFA enrolment is a gate, not a page among others: no nav
    // that could leave the one-time recovery codes behind (#1177).
    pathname === MFA_SETUP_PATH
  ) {
    return <>{children}</>;
  }

  // Public-content pages render in the public shell regardless of auth
  // state. PublicHeader switches its CTA based on `isAuthenticated`, so a
  // logged-in candidate still sees the "Dashboard" affordance there.
  const isPublicShell = isPublicShellPath(pathname);

  if (isAuthenticated && !isPublicShell) {
    // <main> is re-keyed when the page family changes, which remounts it at
    // the top. A trailing numeric id is stripped so a record shares its list's
    // key: the job page's split pane (/admin/jobs/43 -> /44) keeps its <main>
    // between jobs. A person's page is a plain page with its own key, so it
    // always opens at the top, even from a list scrolled far down (a kept
    // <main> would carry that scrollTop over). Back to the list remounts <main>
    // at the top too; the list puts its own offset back (useKeptInfiniteList).
    const pageKey = isPersonPath(pathname) ? pathname : pathname.replace(/\/\d+$/, "");
    const splitPane = isSplitPaneWorkspacePath(pathname);
    return (
      <>
        {/* Viewport-tall, less the phone cookie sheet while it is open: <body>
            pads its end by --cookie-sheet-h, so a plain h-screen made the
            document scroll on top of <main>'s own scroll, and <main>'s end sat
            under the sheet. */}
        <div className="flex h-[calc(100vh-var(--cookie-sheet-h,0px))] flex-col">
          {!isAdminPath && <SkipLink />}
          <Header onMenuToggle={() => setIsSidebarOpen((o) => !o)} isMenuOpen={isSidebarOpen} />
          <div className="flex flex-1 overflow-hidden">
            <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />
            {/* In the admin the scrollbar's room is reserved, so a centred column does not shift between a short and a long page.
                `relative` makes <main> the containing block of anything absolute inside it: an `sr-only`
                heading or live region with no positioned ancestor was placed against the viewport, at its
                spot far down the page, and stretched the document, so the whole shell scrolled away
                (the job desk, #1345). It adds no z-index: <main> is no stacking context, and everything
                that overlaps it (sidebar, scrim, drawer, dialogs, menus, toasts, skip link) has its own. */}
            <main
              key={pageKey}
              id="main-content"
              tabIndex={-1}
              className={`${isAdminPath ? "" : "page-enter "}relative flex-1 focus:outline-none bg-surface p-4 sm:p-6 ${
                splitPane
                  ? "flex min-h-0 flex-col overflow-hidden"
                  : `overflow-y-auto ${isAdminPath ? "[scrollbar-gutter:stable]" : ""}`
              }`}
            >
              {isAdminPath ? (
                <AdminRouteTransition
                  className={splitPane ? "flex min-h-0 flex-1 flex-col" : undefined}
                >
                  {children}
                </AdminRouteTransition>
              ) : (
                children
              )}
            </main>
          </div>
        </div>
      </>
    );
  }

  return <PublicShell pathname={pathname}>{children}</PublicShell>;
}

export default function AppShell({ children }: Props) {
  return (
    <ToastProvider>
      <ShellContent>{children}</ShellContent>
      <Toaster />
    </ToastProvider>
  );
}
