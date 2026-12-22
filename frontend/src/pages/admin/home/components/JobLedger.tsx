import type { ReactNode } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import type { JobApplicationCounts } from "@/types/jobs";

import JobLedgerRow, { LEDGER_COLS } from "./JobLedgerRow";

import type { LedgerTab } from "../homeUtils";

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;

/** Column titles, aligned over the stage nodes of every row below. */
function StageHeads() {
  const { t } = useTranslation("admin");
  return (
    <div
      aria-hidden="true"
      className="hidden grid-cols-4 text-center text-[13px] font-medium min-[900px]:grid"
    >
      {WORKSPACE_STAGES.map((s) => (
        <span key={s.key} className={s.hue.text}>
          {t(`admin:workspace.stages.${s.key}.short`)}
        </span>
      ))}
    </div>
  );
}

function SectionHead({
  title,
  muted,
  heads,
}: {
  title?: string;
  muted?: boolean;
  heads: boolean;
}) {
  return (
    <div
      className={`grid min-h-12 items-end gap-x-8 pb-2 min-[900px]:pe-[29px] ${LEDGER_COLS} ${
        muted ? "mt-10" : ""
      } ${
        // The stage key stays in view while the ledger scrolls (wide layout only).
        // Its own top padding hides what scrolls past; z stays under the drawer backdrop.
        heads ? "min-[900px]:sticky min-[900px]:-top-6 min-[900px]:z-[15] min-[900px]:bg-admin-page min-[900px]:pt-6" : ""
      }`}
    >
      {title ? (
        <h2
          className={`flex items-baseline gap-2.5 text-[15px] ${
            muted ? "font-normal text-admin-muted" : "font-bold text-admin-text"
          }`}
        >
          {title}
        </h2>
      ) : (
        <span />
      )}
      {heads ? <StageHeads /> : <span />}
    </div>
  );
}

interface TabsProps {
  tab: LedgerTab;
  onTab: (tab: LedgerTab) => void;
  /** null while loading: show a placeholder, never a false 0. */
  openCount: number | null;
  closedCount: number | null;
  actions: ReactNode;
  /** The load failed: stop the placeholders pulsing. */
  failed?: boolean;
}

/** Open/closed tabs with the new-job action at the end of the same rule. */
export function LedgerTabs({ tab, onTab, openCount, closedCount, actions, failed = false }: TabsProps) {
  const { t } = useTranslation("admin");
  const reduce = useReducedMotion();
  const tabs: { key: LedgerTab; count: number | null }[] = [
    { key: "open", count: openCount },
    { key: "closed", count: closedCount },
  ];
  return (
    <div className="flex items-end justify-between gap-6 border-b border-white/12">
      <div role="tablist" aria-label={t("admin:home.tabs.label")} className="flex gap-8">
        {tabs.map(({ key, count }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onTab(key)}
              className={`relative flex min-h-11 items-baseline gap-2 pb-4 text-[15px] transition-colors focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35 ${
                selected ? "text-admin-text" : "text-admin-muted hover:text-admin-text"
              }`}
            >
              {t(`admin:home.tabs.${key}`)}
              <b
                className={`text-sm font-bold tabular-nums ${selected ? "text-admin-text" : "text-admin-muted"}`}
              >
                {count ?? (
                  <span
                    aria-hidden="true"
                    className={`inline-block h-3 w-3 rounded-sm bg-white/10 ${failed ? "" : "animate-pulse"}`}
                  />
                )}
              </b>
              {selected && (
                <motion.span
                  layoutId="ledger-tab-rule"
                  transition={reduce ? { duration: 0 } : SPRING}
                  aria-hidden="true"
                  className="absolute inset-x-0 -bottom-px h-px bg-white/70"
                />
              )}
            </button>
          );
        })}
      </div>
      <div className="pb-3">{actions}</div>
    </div>
  );
}

interface LedgerProps {
  tab: LedgerTab;
  waiting: JobApplicationCounts[];
  quiet: JobApplicationCounts[];
  closed: JobApplicationCounts[];
}

export default function JobLedger({ tab, waiting, quiet, closed }: LedgerProps) {
  const { t } = useTranslation("admin");
  if (tab === "closed") {
    return (
      <div>
        <SectionHead heads />
        <ul>
          <AnimatePresence initial={false}>
            {closed.map((j, i) => (
              <JobLedgerRow key={j.job_id} index={i} job={j} variant="slim" />
            ))}
          </AnimatePresence>
        </ul>
      </div>
    );
  }
  return (
    <div>
      {waiting.length > 0 && (
        <>
          <SectionHead title={t("admin:home.sections.waiting")} heads />
          <ul>
            <AnimatePresence initial={false}>
              {waiting.map((j, i) => (
                <JobLedgerRow key={j.job_id} index={i} job={j} variant="tall" />
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
      {quiet.length > 0 && (
        <>
          <SectionHead
            title={t("admin:home.sections.quiet")}
            muted
            heads={waiting.length === 0}
          />
          <ul>
            <AnimatePresence initial={false}>
              {quiet.map((j, i) => (
                <JobLedgerRow key={j.job_id} index={i} job={j} variant="slim" />
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </div>
  );
}
