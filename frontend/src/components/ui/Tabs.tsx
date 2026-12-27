import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { motion, useReducedMotion } from "motion/react";

import { interactive } from "@/design/interactive";
import { SPRING } from "@/design/motion";

import { nextTabIndex, panelId, tabId } from "./tabsUtils";

export interface TabItem {
  id: string;
  label: string;
}

interface TabsProps {
  /** Prefix of the tab and panel ids (and of the indicator's layout id): unique per page. */
  idBase: string;
  /** Names the tab list for assistive tech. */
  label: string;
  tabs: readonly TabItem[];
  value: string;
  onChange: (id: string) => void;
}

/**
 * Horizontal tabs for sub-navigation inside a page (never a second vertical nav beside the app's
 * sidebar). ARIA tabs pattern: one Tab stop (the selected tab), arrows move and select, Home/End
 * jump. The selection is a rule that slides between tabs. Pair each tab with a `TabPanel`.
 */
export default function Tabs({ idBase, label, tabs, value, onChange }: TabsProps) {
  const reduced = useReducedMotion();
  const list = useRef<HTMLDivElement>(null);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // From the tab that has focus, not from `value`: a second key can arrive before the first one's re-render.
    const focused = tabs.findIndex((tab) => document.getElementById(tabId(idBase, tab.id)) === document.activeElement);
    const index = focused >= 0 ? focused : tabs.findIndex((tab) => tab.id === value);
    const rtl = list.current ? getComputedStyle(list.current).direction === "rtl" : false;
    const next = nextTabIndex(e.key, index, tabs.length, rtl);
    if (next === null) return;
    e.preventDefault();
    onChange(tabs[next].id);
    document.getElementById(tabId(idBase, tabs[next].id))?.focus();
  }

  return (
    <div ref={list} role="tablist" aria-label={label} onKeyDown={onKeyDown} className="flex gap-6 border-b border-line">
      {tabs.map((tab) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            id={tabId(idBase, tab.id)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={panelId(idBase, tab.id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            className={`relative min-h-11 px-1 pb-3 text-(length:--text-body) focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--color-focus) ${interactive.link} ${
              selected ? "font-medium text-fg" : "text-fg-muted"
            }`}
          >
            {tab.label}
            {selected && (
              <motion.span
                layoutId={`${idBase}-tab-rule`}
                data-indicator="tab"
                aria-hidden="true"
                transition={reduced ? { duration: 0 } : SPRING}
                className="absolute inset-x-0 -bottom-px h-0.5 bg-fg"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The content of one tab. Every panel stays mounted and the others are `hidden`, so switching tabs
 * keeps what is in them (a half-filled form, codes shown once) and never refetches.
 */
export function TabPanel({ idBase, tab, selected, children }: { idBase: string; tab: string; selected: boolean; children: ReactNode }) {
  return (
    <div role="tabpanel" id={panelId(idBase, tab)} aria-labelledby={tabId(idBase, tab)} hidden={!selected}>
      {children}
    </div>
  );
}
