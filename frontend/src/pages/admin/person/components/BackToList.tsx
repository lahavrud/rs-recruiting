import type { MouseEvent } from "react";

import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";

import { candidatesListPath, openedFromList } from "../personUtils";

/**
 * "חזרה למועמדים". Opened from the list, a plain click goes Back in history, so the list shows
 * the rows it had at the offset it had (a new visit would start at the top). A modified click
 * (new tab) and a page opened any other way (the sidebar's search, an address) follow the link,
 * which carries the list's search and filters.
 */
export default function BackToList({ className }: { className: string }) {
  const { t } = useTranslation("admin");
  const { state } = useLocation();
  const navigate = useNavigate();
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    const isModified = event.metaKey || event.altKey || event.ctrlKey || event.shiftKey;
    if (event.button !== 0 || isModified || !openedFromList(state)) return;
    event.preventDefault();
    navigate(-1);
  };
  return (
    <Link to={candidatesListPath(state)} state={UP_STATE} onClick={onClick} className={className}>
      {t("admin:person.back")}
    </Link>
  );
}
