import type { ReactNode } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import { stageLabelKey, WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import { pressGive } from "@/components/ui/interaction";
import { SPRING } from "@/design/motion";
import type { JobApplicationCounts } from "@/types/jobs";

import { hasPipeline, type LedgerTab } from "../homeUtils";
import JobLedgerRow, { LEDGER_COLS } from "./JobLedgerRow";


/** Column titles, aligned over the stage nodes of every row below. */
function StageHeads() {
  const { t } = useTranslation("admin");
  return (
    <div
      aria-hidden="true"
      className="hidden grid-cols-4 text-center text-meta font-medium wide:grid"
    >
      {WORKSPACE_STAGES.map((s) => (
        <span key={s.key} className={s.hue.text}>
          {t(stageLabelKey(s.key, "short"))}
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
      className={`grid min-h-12 items-end gap-x-8 pb-2 wide:pe-[29px] ${LEDGER_COLS} ${
        muted ? "mt-10" : ""
      } ${
        // The stage key stays in view while the ledger scrolls (wide layout only).
        // Its own top padding hides what scrolls past; z stays under the drawer backdrop.
        heads ? "wide:sticky wide:-top-6 wide:z-[15] wide:bg-surface wide:pt-6" : ""
      }`}
    >
      {title ? (
        <h2
          className={`flex items-baseline gap-2.5 text-body ${
            muted ? "font-normal text-fg-muted" : "font-bold text-fg"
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
      <div role="group" aria-label={t("admin:home.tabs.label")} className="flex gap-8">
        {tabs.map(({ key, count }) => {
          const selected = tab === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={selected}
              onClick={() => onTab(key)}
              className={`relative flex min-h-11 items-baseline gap-2 pb-4 text-body ${pressGive} focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35 ${
                selected ? "text-fg" : "text-fg-muted hover:text-fg"
              }`}
            >
              {t(`admin:home.tabs.${key}`)}
              <b
                className={`text-sm font-bold tabular-nums ${selected ? "text-fg" : "text-fg-muted"}`}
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
                  data-indicator="tab"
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
  /** The page's clock: splits new candidates from long-waiting ones in the rows. */
  now: Date;
  waiting: JobApplicationCounts[];
  quiet: JobApplicationCounts[];
  closed: JobApplicationCounts[];
}

export default function JobLedger({ tab, now, waiting, quiet, closed }: LedgerProps) {
  const { t } = useTranslation("admin");
  if (tab === "closed") {
    // The stage key only over rows that draw a strip; a tab of closed jobs with nobody in a stage has neither.
    const anyPipeline = closed.some(hasPipeline);
    return (
      <div>
        {anyPipeline && <SectionHead heads />}
        <ul>
          <AnimatePresence initial={false}>
            {closed.map((j, i) => (
              <JobLedgerRow key={j.job_id} index={i} job={j} now={now} variant="slim" pipeline={hasPipeline(j)} />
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
                <JobLedgerRow key={j.job_id} index={i} job={j} now={now} variant="tall" />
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
                <JobLedgerRow key={j.job_id} index={i} job={j} now={now} variant="slim" />
              ))}
            </AnimatePresence>
          </ul>
        </>
      )}
    </div>
  );
}
