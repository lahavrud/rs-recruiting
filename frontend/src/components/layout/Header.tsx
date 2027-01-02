import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import Icon from "@/components/ui/Icon";
import Logo from "@/components/ui/Logo";
import { interactive } from "@/design/interactive";
import { useAuth } from "@/hooks/useAuth";
import CandidateSearchTrigger from "@/pages/admin/search/CandidateSearchTrigger";
import { UserRole } from "@/types/enums";

import { CHROME_ICON } from "./chrome";
import { SIDEBAR_ID } from "./sidebarId";

interface HeaderProps {
  onMenuToggle: () => void;
  /** The phone's off-canvas sidebar is open (the menu button's `aria-expanded`). */
  isMenuOpen?: boolean;
}

/**
 * The signed-in top bar: the phone's menu button, the logo, and the account. In the admin the
 * account lives in the sidebar's foot (log out there; the signed-in email is on the settings
 * page), so the bar carries no email, role or log out, and on the phone the person search takes
 * the corner. The company and candidate bars keep their email, role and log out.
 */
export default function Header({ onMenuToggle, isMenuOpen = false }: HeaderProps) {
  const { t } = useTranslation(["auth", "nav", "ui"]);
  const { user, logout } = useAuth();
  const isAdmin = user?.role === UserRole.ADMIN;

  const roleLabel =
    user?.role === UserRole.COMPANY
      ? t("ui:header.roleLabel.COMPANY")
      : t("ui:header.roleLabel.CANDIDATE");

  return (
    <header className="flex h-14 items-center justify-between border-b border-chrome-line bg-chrome px-4 sm:px-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onMenuToggle}
          className={`${interactive.press} ${CHROME_ICON} p-1.5 md:hidden`}
          aria-label={t("nav:toggleNavigation")}
          aria-expanded={isMenuOpen}
          aria-controls={SIDEBAR_ID}
        >
          <Icon name="menu" />
        </button>
        <Link
          to={isAdmin ? "/admin" : "/dashboard"}
          className="flex items-center gap-2.5 transition hover:opacity-80"
        >
          <Logo size={26} isDecorative />
          <span className="text-sm font-medium text-chrome-fg">
            {t("auth:appName")}
          </span>
        </Link>
      </div>

      {isAdmin ? (
        // The phone has no sidebar on screen: the person search sits in the top bar.
        <div className="md:hidden">
          <CandidateSearchTrigger variant="icon" />
        </div>
      ) : (
        <div className="flex items-center gap-3 sm:gap-4">
          <span className="hidden max-w-[160px] truncate text-sm text-chrome-fg sm:block">
            {user?.email}
          </span>
          <span className="hidden rounded-full border border-chrome-line px-2.5 py-0.5 text-xs text-chrome-fg sm:inline-block">
            {roleLabel}
          </span>
          <button
            type="button"
            onClick={logout}
            className={`${interactive.press} rounded-sm border border-chrome-border px-3 py-1.5 text-sm text-chrome-fg hover:border-chrome-border-hover hover:text-chrome-fg-hover`}
          >
            {t("ui:header.logout")}
          </button>
        </div>
      )}
    </header>
  );
}
