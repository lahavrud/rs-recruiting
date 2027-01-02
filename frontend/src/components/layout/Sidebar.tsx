import { useEffect, useRef } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link, NavLink, matchPath, useLocation } from "react-router-dom";

import { totalNew } from "@/components/admin/workspace/jobCounts";
import { stageByKey } from "@/components/admin/workspace/workspaceStages";
import Icon, { type IconName } from "@/components/ui/Icon";
import { pressGive } from "@/components/ui/interaction";
import Tooltip from "@/components/ui/Tooltip";
import { interactive } from "@/design/interactive";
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

import { CHROME_ICON } from "./chrome";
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
            : "text-chrome-fg hover:bg-chrome-wash hover:text-chrome-fg-hover"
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

const ADMIN_NAV: (NavItemDef & { icon: IconName })[] = [
  { labelKey: "nav:adminHome", to: "/admin", icon: "jobs" },
  { labelKey: "nav:companies", to: "/admin/companies", icon: "companies" },
  { labelKey: "nav:candidates", to: "/admin/candidates", icon: "candidates" },
];

/** Pinned to the foot of the nav, apart from the work: the admin's own settings. */
const ADMIN_SETTINGS_NAV: (typeof ADMIN_NAV)[number] = { labelKey: "nav:adminSettings", to: "/admin/settings", icon: "settings" };

/** The jobs badge counts new candidates, so it takes the "new" stage's hue. */
const NEW_HUE = stageByKey("new").hue;

/** A row of the admin nav; `ADMIN_ROW_IDLE` is its look when it is not the current page. */
const ADMIN_ROW = `relative isolate flex h-10 w-full items-center gap-3 rounded-sm px-3 text-(length:--text-body) focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-focus`;
const ADMIN_ROW_IDLE = "text-fg-muted hover:bg-surface-row/60 hover:text-fg active:bg-surface-row";
/** Collapsed to the job page's icon rail (md and up): the icon alone, centred. */
const ADMIN_ROW_RAIL = "md:justify-center md:px-0";

/**
 * The label of a rail icon, beside it on hover and keyboard focus. The rail exists from md up;
 * below md the drawer shows every label, so the tooltip is off there.
 */
function RailTip({ label }: { label: string }) {
  return <Tooltip label={label} side="end" className="max-md:hidden" />;
}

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
      // see). Collapsed, both stay in the accessibility tree (`sr-only`); the tooltip shows the label.
      className={`group ${ADMIN_ROW} ${pressGive} ${isCollapsed ? ADMIN_ROW_RAIL : ""} ${isActive ? "font-medium text-fg" : ADMIN_ROW_IDLE}`}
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
        <Icon name={item.icon} />
        {hasBadge && isCollapsed && (
          <span
            aria-hidden="true"
            className={`absolute -end-1 -top-1 hidden size-2 rounded-full ${NEW_HUE.bar} md:block`}
          />
        )}
      </span>
      <span className={`relative flex-1 ${isCollapsed ? "md:sr-only" : ""}`}>{label}</span>
      {/* A flex row lays this space out as nothing; it keeps the name "משרות 5", not "משרות5". */}
      {hasBadge && " "}
      {hasBadge && (
        <span
          className={`relative text-(length:--text-meta) tabular-nums ${NEW_HUE.text} ${isCollapsed ? "md:sr-only" : ""}`}
        >
          {badge}
        </span>
      )}
      {/* The tooltip reads as the name does ("משרות 5"): the rail shows the count only as a dot. */}
      {isCollapsed && <RailTip label={hasBadge ? `${label} ${badge}` : label} />}
    </Link>
  );
}

/** Log out, at the foot of the admin nav under settings: the one place for it at every width. */
function AdminLogoutRow({ isCollapsed }: { isCollapsed: boolean }) {
  const { t } = useTranslation("ui");
  const { logout } = useAuth();
  const label = t("ui:header.logout");
  return (
    <button type="button" onClick={logout} className={`group ${ADMIN_ROW} ${pressGive} ${ADMIN_ROW_IDLE} ${isCollapsed ? ADMIN_ROW_RAIL : ""}`}>
      <Icon name="logout" />
      <span className={`flex-1 text-start ${isCollapsed ? "md:sr-only" : ""}`}>{label}</span>
      {isCollapsed && <RailTip label={label} />}
    </button>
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
            <li>
              <AdminLogoutRow isCollapsed={isCollapsed} />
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
          className="fixed inset-0 z-40 bg-scrim md:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      {/* Closed below md it is off-screen and invisible, so its links are no Tab stops;
          visibility is in the transition so it hides only after sliding out. Below md it scrolls:
          on a short screen (320x256) settings and log out, the admin's only way out, fall below
          its edge. Below md it and its scrim are z-40, above the page's own fixed bars (the
          job page's Verdict bar and phone job switcher are z-30, and at a tie the later one in the
          DOM paints on top, so the Verdict bar covered settings and log out). Dialogs (z-40 overlay,
          z-50 content, portalled after it) and toasts still cover it. */}
      <aside
        aria-label={t("nav:sidebar")}
        ref={asideRef}
        id={SIDEBAR_ID}
        className={`
          fixed inset-y-0 start-0 z-30 max-md:z-40 flex w-52 flex-col overflow-hidden max-md:overflow-y-auto ${isCollapsed ? "md:w-14 md:overflow-visible" : ""} border-e border-chrome-line
          bg-chrome transition-[transform,visibility] duration-200 ease-in-out
          md:relative md:visible md:translate-x-0
          ${isOpen ? "translate-x-0" : "max-md:invisible max-md:ltr:-translate-x-full max-md:rtl:translate-x-full"}
        `}
      >
        <div className="flex items-center justify-between border-b border-chrome-line px-4 py-3 md:hidden">
          <span className="text-sm text-chrome-fg">{t("nav:menu")}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className={`${interactive.press} ${CHROME_ICON} p-1`}
            aria-label={t("nav:closeNavigation")}
          >
            <Icon name="close" size="sm" />
          </button>
        </div>
        {navContent}
      </aside>
    </>
  );
}
