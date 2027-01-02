import { type ReactNode, useEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";

import { openCookieSettings } from "@/components/ui/cookieConsentUtils";
import Icon from "@/components/ui/Icon";
import Logo from "@/components/ui/Logo";
import Toaster from "@/components/ui/Toaster";
import { ToastProvider } from "@/contexts/ToastContext";
import { useThemeScope } from "@/design/useThemeScope";
import { useAuth } from "@/hooks/useAuth";
import { firstFocusable, useModalFocus } from "@/hooks/useModalFocus";
import { MFA_SETUP_PATH } from "@/services/api";

import AdminRouteTransition from "./AdminRouteTransition";
import Header from "./Header";
import Sidebar from "./Sidebar";
import SkipLink from "./SkipLink";

interface Props {
  children: ReactNode;
}

/* ── Public footer ───────────────────────────────────────────────────────── */
export function PublicFooter() {
  const { t } = useTranslation(["auth", "common", "cookies", "http", "landing", "nav"]);
  return (
    <footer className="border-t border-white/8 bg-void">
      <div className="mx-auto flex max-w-4xl flex-col items-center gap-5 px-6 py-8 sm:flex-row sm:justify-between">
        <Link to="/" className="shrink-0">
          <Logo size={24} />
        </Link>
        <nav className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-white/50">
          <Link to="/jobs" className="transition hover:text-white/60">
            {t("nav:jobs")}
          </Link>
          <Link to="/articles" className="transition hover:text-white/60">
            {t("nav:articles")}
          </Link>
          <Link to="/about" className="transition hover:text-white/60">
            {t("nav:about")}
          </Link>
          <Link to="/contact" className="transition hover:text-white/60">
            {t("nav:contact")}
          </Link>
          <Link to="/privacy-policy" className="transition hover:text-white/60">
            {t("nav:privacy-policy")}
          </Link>
          <Link to="/terms" className="transition hover:text-white/60">
            {t("nav:terms")}
          </Link>
          <Link to="/accessibility" className="transition hover:text-white/60">
            {t("nav:accessibility")}
          </Link>
          <button type="button" onClick={openCookieSettings} className="transition hover:text-white/60">
            {t("cookies:settingsLink")}
          </button>
        </nav>
        <p className="text-xs text-white/50">
          &copy; {new Date().getFullYear()}{" "}
          <span className="text-copper">RS Recruiting</span>.{" "}
          {t("landing:footer.copyright")}
        </p>
      </div>
    </footer>
  );
}

/* ── Public header ───────────────────────────────────────────────────────── */
/** The phone menu overlay's id, named by its button's `aria-controls`. */
const PUBLIC_MENU_ID = "public-menu";

export function PublicHeader({ isTransparent = false }: { isTransparent?: boolean }) {
  const { t } = useTranslation(["auth", "common", "http", "landing", "nav"]);
  const { isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // A route change closes the menu: browser Back left it open over the new page.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setIsMenuOpen(false);
  }
  // The phone menu is a full-screen overlay: while open it is modal, focus starts on its first
  // link, Escape or its own close button closes it, and focus goes back to the menu button.
  // Closed, it is inert. (The menu button can't serve as the close: the header is its own
  // stacking context under the overlay, so the overlay covers it.)
  const menuRef = useRef<HTMLDivElement>(null);
  const menuNavRef = useRef<HTMLElement>(null);
  useModalFocus({
    open: isMenuOpen,
    onClose: () => setIsMenuOpen(false),
    keep: [menuRef],
    initialFocus: () => firstFocusable(menuNavRef.current),
    closeWhen: "(min-width: 40rem)", // `sm`, where the button is hidden
  });
  // When isTransparent=true, track scroll to solidify the bar
  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    document.body.style.overflow = isMenuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isMenuOpen]);

  useEffect(() => {
    if (!isTransparent) return;
    const onScroll = () => setIsScrolled(window.scrollY > 60);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isTransparent]);

  // Stagger delay for the mobile menu links cascading in on open
  const STAGGER_BASE_MS = 80;
  const STAGGER_STEP_MS = 40;

  const links = [
    { to: "/jobs", label: t("nav:jobs") },
    { to: "/articles", label: t("nav:articles") },
    { to: "/about", label: t("nav:about") },
    { to: "/contact", label: t("nav:contact") },
  ];

  // Glass style (landing page at top): white-tinted frosted glass
  // Solid style (all other pages, or after scrolling): dark void bar
  const isSolid = !isTransparent || isScrolled;

  const isLinkActive = (to: string) => pathname === to || pathname.startsWith(`${to}/`);

  return (
    <>
      {/* ── Navbar — full-width, fixed to top ─────────────────────────── */}
      <header
        className="fixed inset-x-0 top-0 z-40 transition-all duration-300"
        style={{
          background: isSolid
            ? "color-mix(in srgb, var(--color-void) 95%, transparent)"
            : "rgba(255,255,255,0.06)",
          backdropFilter: "blur(12px)",
          borderBottom: isSolid
            ? "1px solid rgba(255,255,255,0.06)"
            : "1px solid rgba(255,255,255,0.08)",
          boxShadow: isSolid ? "0 8px 24px -16px rgba(0,0,0,0.6)" : "none",
        }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-2.5 shrink-0">
            <Logo size={26} isDecorative />
            <span className="font-wordmark text-[15px] tracking-widest text-gold/80 transition hover:text-gold">
              RS Recruiting
            </span>
          </Link>

          {/* Desktop links */}
          <nav className="hidden items-center gap-7 sm:flex">
            {links.map((l) => {
              const isActive = isLinkActive(l.to);
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`relative py-1 text-sm transition after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:origin-center after:bg-copper after:transition-transform after:duration-300 ${
                    isActive
                      ? "text-white/90 after:scale-x-100"
                      : "text-white/50 after:scale-x-0 hover:text-white/80 hover:after:scale-x-100"
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
            <div className="h-5 w-px bg-white/10" />
            {isAuthenticated ? (
              <Link
                to="/dashboard"
                className="relative inline-flex items-center gap-2 border border-white/15 px-5 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-white/70 transition-colors duration-300 hover:border-copper/50 hover:text-copper"
                style={{
                  clipPath:
                    "polygon(0 0, 100% 0, 100% 100%, 10px 100%, 0 calc(100% - 10px))",
                }}
              >
                {t("nav:dashboard")}
              </Link>
            ) : (
              <Link
                to="/login"
                className="relative inline-flex items-center gap-2 bg-action px-5 py-2 text-xs font-semibold uppercase tracking-[0.15em] text-on-action transition-colors duration-300 hover:bg-action-hover"
                style={{
                  clipPath:
                    "polygon(0 0, 100% 0, 100% 100%, 10px 100%, 0 calc(100% - 10px))",
                }}
              >
                <span className="brass-hairline absolute inset-x-0 top-0 h-px" />
                {t("auth:login.submitText")}
              </Link>
            )}
          </nav>

          {/* Mobile hamburger — morphs into an × when the menu is isMenuOpen */}
          <button
            type="button"
            onClick={() => setIsMenuOpen((o) => !o)}
            aria-label={t("nav:menu")}
            aria-expanded={isMenuOpen}
            aria-controls={PUBLIC_MENU_ID}
            className="relative z-[60] flex size-9 flex-col items-center justify-center gap-[5px] sm:hidden"
          >
            <span
              className="block h-px w-5 rounded-full bg-white/55 transition-all duration-300"
              style={{
                transform: isMenuOpen ? "translateY(5.5px) rotate(45deg)" : "none",
              }}
            />
            <span
              className="block h-px w-5 rounded-full bg-white/55 transition-all duration-300"
              style={{ opacity: isMenuOpen ? 0 : 1 }}
            />
            <span
              className="block h-px w-3.5 self-end rounded-full bg-white/55 transition-all duration-300"
              style={{
                width: isMenuOpen ? "1.25rem" : undefined,
                transform: isMenuOpen ? "translateY(-5.5px) rotate(-45deg)" : "none",
              }}
            />
          </button>
        </div>
      </header>

      {/* ── Mobile overlay — portal to document.body so it's never clipped ── */}
      {createPortal(
        <div
          ref={menuRef}
          id={PUBLIC_MENU_ID}
          role="dialog"
          aria-modal="true"
          aria-label={t("nav:menu")}
          inert={!isMenuOpen}
          className="fixed inset-0 z-50 flex flex-col bg-void"
          style={{
            opacity: isMenuOpen ? 1 : 0,
            pointerEvents: isMenuOpen ? "auto" : "none",
            visibility: isMenuOpen ? "visible" : "hidden",
            transition: "opacity 0.25s ease",
            backgroundImage:
              "radial-gradient(circle at 85% 0%, color-mix(in srgb, var(--color-copper) 12%, transparent), transparent 55%)",
          }}
        >
          {/* Top bar */}
          <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
            <Link
              to="/"
              onClick={() => setIsMenuOpen(false)}
              className="flex items-center gap-2.5"
            >
              <Logo size={26} isDecorative />
              <span className="font-wordmark text-[15px] font-light tracking-widest text-gold/80">
                RS Recruiting
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setIsMenuOpen(false)}
              aria-label={t("nav:closeNavigation")}
              className="-me-1.5 flex size-9 items-center justify-center rounded-sm text-white/55 transition-colors hover:text-white"
            >
              <Icon name="close" />
            </button>
          </div>

          {/* Links */}
          <nav ref={menuNavRef} className="flex flex-1 flex-col justify-center px-7">
            {links.map((l, i) => {
              const isActive = isLinkActive(l.to);
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  onClick={() => setIsMenuOpen(false)}
                  className={`group flex items-center justify-between border-b border-white/8 py-6 text-2xl font-light transition-all duration-300 ${
                    isActive ? "text-white" : "text-white/60 hover:text-white"
                  }`}
                  style={{
                    opacity: isMenuOpen ? 1 : 0,
                    transform: isMenuOpen ? "translateY(0)" : "translateY(8px)",
                    transitionDelay: isMenuOpen
                      ? `${STAGGER_BASE_MS + i * STAGGER_STEP_MS}ms`
                      : "0ms",
                  }}
                >
                  <span className="flex items-center gap-3">
                    {isActive && <span className="size-1.5 rounded-full bg-copper" />}
                    {l.label}
                  </span>
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.5}
                    className="size-4 text-copper/35 transition-transform duration-200 group-hover:-translate-x-1"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M15.75 19.5 8.25 12l7.5-7.5"
                    />
                  </svg>
                </Link>
              );
            })}

            {isAuthenticated ? (
              <Link
                to="/dashboard"
                onClick={() => setIsMenuOpen(false)}
                className="relative mt-8 inline-flex items-center gap-2 self-start border border-white/15 px-7 py-3 text-xs font-semibold uppercase tracking-[0.15em] text-white/70 transition-colors duration-300 hover:border-copper/50 hover:text-copper"
                style={{
                  clipPath:
                    "polygon(0 0, 100% 0, 100% 100%, 14px 100%, 0 calc(100% - 14px))",
                  opacity: isMenuOpen ? 1 : 0,
                  transform: isMenuOpen ? "translateY(0)" : "translateY(8px)",
                  transitionDelay: isMenuOpen
                    ? `${STAGGER_BASE_MS + links.length * STAGGER_STEP_MS}ms`
                    : "0ms",
                  transitionProperty: "opacity, transform, color, border-color",
                  transitionDuration: "300ms",
                }}
              >
                {t("nav:dashboard")}
              </Link>
            ) : (
              <Link
                to="/login"
                onClick={() => setIsMenuOpen(false)}
                className="relative mt-8 inline-flex items-center gap-2 self-start bg-action px-7 py-3 text-xs font-semibold uppercase tracking-[0.15em] text-on-action transition-colors duration-300 hover:bg-action-hover"
                style={{
                  clipPath:
                    "polygon(0 0, 100% 0, 100% 100%, 14px 100%, 0 calc(100% - 14px))",
                  opacity: isMenuOpen ? 1 : 0,
                  transform: isMenuOpen ? "translateY(0)" : "translateY(8px)",
                  transitionDelay: isMenuOpen
                    ? `${STAGGER_BASE_MS + links.length * STAGGER_STEP_MS}ms`
                    : "0ms",
                  transitionProperty: "opacity, transform, background-color",
                  transitionDuration: "300ms",
                }}
              >
                <span className="brass-hairline absolute inset-x-0 top-0 h-px" />
                {t("auth:login.submitText")}
              </Link>
            )}
          </nav>

          <p className="px-7 py-6 text-xs text-white/50">
            &copy; {new Date().getFullYear()} RS Recruiting
          </p>
        </div>,
        document.body,
      )}
    </>
  );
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
    // <main> would carry that scrollTop over).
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
            {/* In the admin the scrollbar's room is reserved, so a centred column does not shift between a short and a long page. */}
            <main
              key={pageKey}
              id="main-content"
              tabIndex={-1}
              className={`${isAdminPath ? "" : "page-enter "}flex-1 focus:outline-none bg-surface p-4 sm:p-6 ${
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

  // Hero pages start their own full-bleed section from y=0 (navbar floats over it)
  const heroRoutes = new Set(["/", "/about", "/contact", "/jobs"]);
  // Single-screen pages fill the viewport height, but grow and scroll when the content
  // doesn't fit (a short phone, 200% zoom): a fixed height cut the footer off (WCAG 1.4.10).
  const singleScreenRoutes = new Set(["/contact"]);

  // All public pages: single shell — header and footer owned here (DRY).
  // Heights leave out the phone cookie sheet while it is open (body pads its
  // end by --cookie-sheet-h), so a single-screen page doesn't scroll when it fits and a
  // short page isn't pushed a sheet's height past the screen.
  return (
    <div
      className={`flex flex-col bg-void ${
        singleScreenRoutes.has(pathname)
          ? "min-h-[calc(100dvh-var(--cookie-sheet-h,0px))]"
          : "min-h-[calc(100vh-var(--cookie-sheet-h,0px))]"
      }`}
    >
      <SkipLink />
      <PublicHeader isTransparent={heroRoutes.has(pathname)} />
      {/* flex flex-col so children can use flex-1 to fill remaining height */}
      <main
        key={pathname}
        id="main-content"
        tabIndex={-1}
        className="page-enter flex flex-1 flex-col focus:outline-none"
      >
        {children}
      </main>
      <PublicFooter />
    </div>
  );
}

export default function AppShell({ children }: Props) {
  return (
    <ToastProvider>
      <ShellContent>{children}</ShellContent>
      <Toaster />
    </ToastProvider>
  );
}
