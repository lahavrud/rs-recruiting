import { useEffect, useRef, type ReactNode } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, matchPath, useLocation } from "react-router-dom";

import { totalNew } from "@/components/admin/workspace/jobCounts";
import { pressGive } from "@/components/ui/interaction";
import { SPRING } from "@/design/motion";
import { useAuth } from "@/hooks/useAuth";
import { useJobCounts } from "@/hooks/useJobCounts";
import { useModalFocus } from "@/hooks/useModalFocus";
import { usePendingCompanies } from "@/hooks/usePendingCompanies";
import { AdminCandidatesListPage, AdminCompaniesPage, AdminHomePage, AdminSettingsPage } from "@/pages/admin/adminNavRoutes";
import { isUnresolvedRecordState } from "@/pages/admin/legacyRoutes";
import CandidateSearchTrigger from "@/pages/admin/search/CandidateSearchTrigger";
import { UserRole } from "@/types/enums";
import { preloadOnIdle } from "@/utils/lazyWithRetry";

import { SIDEBAR_ID } from "./sidebarId";

// ─── Types ────────────────────────────────────────────────────────────────────

interface NavItemDef {
  labelKey: string;
  to: string;
  badge?: number | null;
}

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
}

// ─── Single nav link row ──────────────────────────────────────────────────────

function NavRow({
  item,
  onClose,
}: {
  item: NavItemDef;
  onClose: () => void;
}) {
  const { t } = useTranslation("nav");
  return (
    <NavLink
      to={item.to}
      end={item.to === "/dashboard"}
      onClick={onClose}
      className={({ isActive }) =>
        `flex items-center justify-between rounded-sm px-3 py-2 text-sm transition ${
          isActive
            ? "bg-copper/12 font-medium text-copper-light"
            : "text-white/50 hover:bg-white/5 hover:text-white/70"
        }`
      }
    >
      <span>{t(item.labelKey)}</span>
      {item.badge != null && item.badge > 0 && (
        <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-action px-1 py-px text-(length:--fs-tag) font-semibold text-on-action">
          {item.badge}
        </span>
      )}
    </NavLink>
  );
}

/** Where the sidebar stops being an off-canvas panel (`md`). */
const MD_UP = "(min-width: 48rem)";

// ─── Admin nav: the work above, settings at the foot; icon rail on the job page ─

const ICON_PROPS = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  className: "size-[18px] shrink-0",
} as const;

const ADMIN_NAV: (NavItemDef & { icon: ReactNode })[] = [
  {
    labelKey: "nav:adminHome",
    to: "/admin",
    icon: (
      <svg {...ICON_PROPS}>
        <rect x="3.5" y="7.5" width="17" height="12" rx="1" />
        <path d="M9 7.5V5.5h6v2M3.5 13h17" />
      </svg>
    ),
  },
  {
    labelKey: "nav:companies",
    to: "/admin/companies",
    icon: (
      <svg {...ICON_PROPS}>
        <path d="M4.5 20V5.5h10V20M14.5 10h5V20M3 20h18M8 9h2M8 13h2M8 17h2" />
      </svg>
    ),
  },
  {
    labelKey: "nav:candidates",
    to: "/admin/candidates",
    icon: (
      <svg {...ICON_PROPS}>
        <circle cx="12" cy="8.5" r="3.5" />
        <path d="M5 20c.6-3.6 3.2-5.5 7-5.5s6.4 1.9 7 5.5" />
      </svg>
    ),
  },
];

/** Pinned to the foot of the nav, apart from the work: the admin's own settings. */
const ADMIN_SETTINGS_NAV: (typeof ADMIN_NAV)[number] = {
  labelKey: "nav:adminSettings",
  to: "/admin/settings",
  icon: (
    <svg {...ICON_PROPS}>
      <path d="M4.5 7h8M16.5 7h3M4.5 17h3M11.5 17h8" />
      <circle cx="14.5" cy="7" r="2" />
      <circle cx="9.5" cy="17" r="2" />
    </svg>
  ),
};

function AdminNavRow({
  item,
  isCollapsed,
  badge,
  onClose,
}: {
  item: (typeof ADMIN_NAV)[number];
  isCollapsed: boolean;
  badge: number | null;
  onClose: () => void;
}) {
  const { t } = useTranslation("nav");
  const { pathname } = useLocation();
  const reduced = useReducedMotion();
  // Jobs own the home and the job page; the rest match their section.
  const isActive =
    item.to === "/admin"
      ? pathname === "/admin" || pathname.startsWith("/admin/jobs")
      : pathname.startsWith(item.to);
  const label = t(item.labelKey);
  const hasBadge = badge != null && badge > 0;
  return (
    <Link
      to={item.to}
      aria-current={isActive ? "page" : undefined}
      onClick={onClose}
      // The name is the visible label and count (WCAG 2.5.3: a voice user says what they
      // see). Collapsed, both stay in the accessibility tree; the tooltip names the icon.
      title={isCollapsed ? label : undefined}
      className={`relative isolate flex h-10 items-center gap-3 rounded-sm px-3 text-(length:--text-body) ${pressGive} focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-white/35 ${
        isCollapsed ? "md:justify-center md:px-0" : ""
      } ${
        isActive
          ? "font-medium text-fg"
          : "text-fg-muted hover:bg-surface-row/60 hover:text-fg active:bg-surface-row"
      }`}
    >
      {isActive && (
        // The current item's background is one shared element: it slides to the next current item.
        <motion.span
          layoutId="admin-nav-indicator"
          data-indicator="nav"
          aria-hidden="true"
          transition={reduced ? { duration: 0 } : SPRING}
          className="absolute inset-0 -z-10 rounded-sm bg-surface-row"
        />
      )}
      <span className="relative flex">
        {item.icon}
        {hasBadge && isCollapsed && (
          <span
            aria-hidden="true"
            className="absolute -end-1 -top-1 hidden size-2 rounded-full bg-stage-new md:block"
          />
        )}
      </span>
      <span className={`relative flex-1 ${isCollapsed ? "md:sr-only" : ""}`}>{label}</span>
      {/* A flex row lays this space out as nothing; it keeps the name "משרות 5", not "משרות5". */}
      {hasBadge && " "}
      {hasBadge && (
        <span
          className={`relative text-(length:--text-meta) tabular-nums text-stage-new-text ${isCollapsed ? "md:sr-only" : ""}`}
        >
          {badge}
        </span>
      )}
    </Link>
  );
}

// ─── Sidebar ──────────────────────────────────────────────────────────────────

export default function Sidebar({ isOpen, onClose }: SidebarProps) {
  const { t } = useTranslation("nav");
  const { user } = useAuth();

  // Two badges, each from the store the home status line reads, so they agree.
  // Jobs: new candidates (under LONG_WAIT_DAYS) waiting for a first look in open
  // jobs; a move on the job page updates it. Long-waiting ones are backlog: the
  // home lists them apart, so the badge leaves them out. Companies: registrations
  // waiting for approval, which otherwise show only on the companies page's tab.
  const isAdminUser = user?.role === UserRole.ADMIN;
  const { data: jobCounts } = useJobCounts(isAdminUser);
  const { data: pendingCompanies } = usePendingCompanies(isAdminUser);
  const badges: Record<string, number | null> = {
    "/admin": jobCounts ? totalNew(jobCounts, new Date()).candidates : null,
    "/admin/companies": pendingCompanies,
  };
  const { pathname, state } = useLocation();
  // The job page gives its width to the stage column, so the nav shrinks to icons. So does the old
  // record's address while it finds the job page it leads to, so nothing jumps when it lands; once
  // it knows it leads nowhere (not found, failed), the nav opens again.
  const isCollapsed =
    matchPath("/admin/jobs/:id", pathname) != null ||
    (matchPath("/admin/applications/:id", pathname) != null && !isUnresolvedRecordState(state));

  const companyNav: NavItemDef[] = [
    { labelKey: "nav:dashboard", to: "/dashboard" },
    { labelKey: "nav:myJobs", to: "/company/jobs" },
    { labelKey: "nav:companyProfile", to: "/company/profile" },
  ];

  const candidateNav: NavItemDef[] = [
    { labelKey: "nav:dashboard", to: "/dashboard" },
    { labelKey: "nav:browseJobs", to: "/jobs" },
    { labelKey: "nav:myApplications", to: "/candidate/applications" },
    { labelKey: "nav:myProfile", to: "/candidate/profile" },
  ];

  // The pages this nav links to load before the first click on them, not on it.
  useEffect(() => {
    if (!isAdminUser) return;
    return preloadOnIdle([AdminHomePage, AdminCompaniesPage, AdminCandidatesListPage, AdminSettingsPage]);
  }, [isAdminUser]);

  const flatNav = user?.role === UserRole.CANDIDATE ? candidateNav : companyNav;

  // Below md the sidebar is an off-canvas panel (the menu button opens it; it is never open
  // wider): while open it is modal, focus starts on its close button, Escape closes it and
  // focus goes back to the menu button.
  const asideRef = useRef<HTMLElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalFocus({
    open: isOpen,
    onClose,
    keep: [asideRef, scrimRef],
    initialFocus: () => closeRef.current,
    closeWhen: MD_UP,
  });

  const navContent = (
    <nav aria-label={t("nav:mainNavigation")} className={`flex flex-1 flex-col p-3 ${isCollapsed ? "md:px-0" : ""}`}>
      {user?.role === UserRole.ADMIN ? (
        <>
          <ul className="space-y-0.5">
            <li className="pb-2">
              <CandidateSearchTrigger variant="nav" isCollapsed={isCollapsed} onOpen={onClose} />
            </li>
            {ADMIN_NAV.map((item) => (
              <li key={item.to}>
                <AdminNavRow
                  item={item}
                  isCollapsed={isCollapsed}
                  badge={badges[item.to] ?? null}
                  onClose={onClose}
                />
              </li>
            ))}
          </ul>
          <ul className="mt-auto border-t border-line pt-3">
            <li>
              <AdminNavRow item={ADMIN_SETTINGS_NAV} isCollapsed={isCollapsed} badge={null} onClose={onClose} />
            </li>
          </ul>
        </>
      ) : (
        <div className="space-y-0.5">
          {flatNav.map((item) => (
            <NavRow key={item.to} item={item} onClose={onClose} />
          ))}
        </div>
      )}
    </nav>
  );

  return (
    <>
      {isOpen && (
        <div
          ref={scrimRef}
          className="fixed inset-0 z-20 bg-black/50 md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      {/* Closed below md it is off-screen and invisible, so its links are no Tab stops;
          visibility is in the transition so it hides only after sliding out. */}
      <aside
        aria-label={t("nav:sidebar")}
        ref={asideRef}
        id={SIDEBAR_ID}
        className={`
          fixed inset-y-0 start-0 z-30 flex w-52 flex-col overflow-hidden ${isCollapsed ? "md:w-14" : ""} border-e border-white/8
          bg-void transition-[transform,visibility] duration-200 ease-in-out
          md:static md:visible md:translate-x-0
          ${isOpen ? "translate-x-0" : "max-md:invisible max-md:ltr:-translate-x-full max-md:rtl:translate-x-full"}
        `}
      >
        <div className="flex items-center justify-between border-b border-white/8 px-4 py-3 md:hidden">
          <span className="text-sm text-white/50">{t("nav:menu")}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-sm p-1 text-white/50 transition hover:bg-white/5 hover:text-white/60"
            aria-label={t("nav:closeNavigation")}
          >
            <svg
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.5}
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        {navContent}
      </aside>
    </>
  );
}
