import { useEffect, useRef } from "react";

import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import Icon from "@/components/ui/Icon";
import { interactive } from "@/design/interactive";
import { SPRING } from "@/design/motion";

import { SETTINGS_SECTIONS } from "../settingsSections";

interface Props {
  active: string;
  onSelect: (id: string) => void;
}

/**
 * The settings sections as anchor links: a column beside the cards on a wide screen, a row above
 * them on a phone. The current one carries a shared background that slides to the next.
 */
export default function SettingsIndex({ active, onSelect }: Props) {
  const { t } = useTranslation(["admin", "ui"]);
  const reduced = useReducedMotion();
  const row = useRef<HTMLUListElement>(null);

  // On a phone the links are a row that can scroll sideways: keep the current one in view, on load
  // too. Only the row scrolls (never scrollIntoView, which would also pull the page up to the index).
  useEffect(() => {
    const list = row.current;
    const link = list?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!list || !link || list.scrollWidth <= list.clientWidth) return;
    const box = list.getBoundingClientRect();
    const at = link.getBoundingClientRect();
    const by = at.left < box.left ? at.left - box.left : at.right > box.right ? at.right - box.right : 0;
    if (by !== 0) list.scrollBy({ left: by, behavior: reduced ? "auto" : "smooth" });
  }, [active, reduced]);

  return (
    <nav aria-label={t("admin:settings.indexLabel")} className="wide:sticky wide:top-6 wide:self-start">
      <ul ref={row} className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 wide:mx-0 wide:flex-col wide:overflow-visible wide:px-0">
        {SETTINGS_SECTIONS.map((section) => {
          const isActive = section.id === active;
          return (
            <li key={section.id} className="shrink-0">
              <a
                href={`#${section.id}`}
                aria-current={isActive ? "location" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onSelect(section.id);
                }}
                className={`relative flex h-control-sm items-center gap-2.5 rounded-control px-3 text-(length:--text-small) whitespace-nowrap ${interactive.item} focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-(--color-focus) ${
                  isActive ? "font-medium text-fg" : "text-fg-muted"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="settings-index-indicator"
                    data-indicator="settings"
                    aria-hidden="true"
                    transition={reduced ? { duration: 0 } : SPRING}
                    className="absolute inset-0 rounded-control bg-surface-row"
                  />
                )}
                <Icon name={section.icon} size="sm" className="relative" />
                <span className="relative">{t(section.labelKey)}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
