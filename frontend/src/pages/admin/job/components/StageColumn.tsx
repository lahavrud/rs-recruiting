import { useRef, useState } from "react";
import type { ReactNode } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import RollingNumber from "@/components/admin/workspace/RollingNumber";
import CompanyName from "@/components/ui/CompanyName";
import type { ApplicationWithDetails } from "@/types/candidates";
import type { JobApplicationCounts } from "@/types/jobs";
import { formatTimeAgo } from "@/utils/formatDate";

import { calm } from "../jobMotion";
import { JOB_STAGES, type JobStageKey } from "../jobStages";
import JobSwitcher from "./JobSwitcher";


/** A name that has just been moved into a stage that is not the open one. */
export interface Arriving {
  id: number;
  name: string;
  ago: string;
  stage: JobStageKey;
}

interface Props {
  title: string | null;
  company: string | null;
  location: string | null;
  jobId: number;
  jobs: JobApplicationCounts[];
  /** Per-stage count, or null while nothing is known yet. */
  counts: Record<JobStageKey, number | null>;
  openStage: JobStageKey;
  people: ApplicationWithDetails[];
  isLoading: boolean;
  error: boolean;
  selectedId: number | null;
  arriving: Arriving | null;
  onPickStage: (key: JobStageKey) => void;
  onSelect: (id: number) => void;
  onRetry: () => void;
  onEdit: () => void;
  sentinel: ReactNode;
}

function Person({
  id,
  name,
  ago,
  current,
  fill,
  onSelect,
}: {
  id: number;
  name: string;
  ago: string;
  current?: boolean;
  fill?: boolean;
  onSelect?: () => void;
}) {
  return (
    <li>
      <motion.button
        layoutId={`person-${id}`}
        layout="position"
        type="button"
        onClick={onSelect}
        tabIndex={onSelect ? 0 : -1}
        aria-hidden={onSelect ? undefined : true}
        aria-current={current ? "true" : undefined}
        className={`flex min-h-11 w-full items-baseline justify-between gap-3 rounded-sm px-3 py-2.5 text-start ${
          fill ? "bg-admin-row" : current ? "bg-white/10" : "hover:bg-white/6"
        }`}
      >
        <span className={`text-[16px] leading-snug text-admin-text ${current ? "font-semibold" : ""}`}>{name}</span>
        <time className="whitespace-nowrap text-[14px] text-admin-muted">{ago}</time>
      </motion.button>
    </li>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="טוען" className="space-y-1 px-1.5 pb-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-11 animate-pulse rounded-sm bg-white/6" style={{ animationDelay: `${i * 120}ms` }} />
      ))}
    </div>
  );
}

/**
 * One column that is both the stage tabs and the list: every stage is a row
 * with its hue and count; the open one unfolds to the candidates in it. The
 * headers sit above the rows (z-10) so a name travelling to the next stage
 * slides under them.
 */
export default function StageColumn(p: Props) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const [switcher, setSwitcher] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const slide = reduced ? { duration: 0.12 } : calm(0.28);

  return (
    <nav aria-label={t("admin:jobPage.stagesLabel")} className="min-w-0">
      <div className="relative pb-5">
        <Link to="/admin" className="inline-flex h-9 items-center text-[14px] text-admin-muted hover:text-admin-text">
          {t("admin:jobPage.back")}
        </Link>
        <div className="flex items-start gap-1">
          <button
            ref={anchor}
            type="button"
            aria-haspopup="dialog"
            aria-expanded={switcher}
            aria-label={`${p.title ?? ""}. ${t("admin:jobPage.switchJob")}`}
            onClick={() => setSwitcher((o) => !o)}
            className="-mx-2 flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 text-start hover:bg-white/6"
          >
            {p.title ? (
              <span className="text-[19px] font-semibold leading-snug text-admin-text">{p.title}</span>
            ) : (
              <span className="h-6 w-40 animate-pulse rounded-sm bg-white/8" />
            )}
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 fill-none stroke-admin-muted stroke-2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
        </div>
        <p className="mt-0.5 min-h-5 text-[15px] text-admin-muted">
          {p.company && <CompanyName name={p.company} />}
          {p.company && p.location ? ", " : ""}
          {p.location}
        </p>
        <button
          type="button"
          onClick={p.onEdit}
          className="-mx-2 mt-1 inline-flex h-9 items-center rounded-sm px-2 text-[14px] text-admin-muted hover:bg-white/6 hover:text-admin-text"
        >
          {t("admin:jobPage.editJob")}
        </button>
        {switcher && (
          <JobSwitcher jobs={p.jobs} currentId={p.jobId} anchorRef={anchor} onClose={() => setSwitcher(false)} />
        )}
      </div>

      <ol className="grid gap-1">
        {JOB_STAGES.map((stage) => {
          const open = stage.key === p.openStage;
          const raw = p.counts[stage.key];
          const shown = raw == null ? null : raw - (p.arriving?.stage === stage.key ? 1 : 0);
          const receiving = p.arriving?.stage === stage.key && !open;
          return (
            <motion.li
              key={stage.key}
              layout="position"
              className={`rounded-sm ${open ? `${stage.hue.tint} pb-1.5` : ""} ${receiving ? stage.hue.tint : ""}`}
            >
              <button
                type="button"
                aria-expanded={open}
                onClick={() => p.onPickStage(stage.key)}
                className={`relative z-10 flex h-12 w-full items-center gap-3 rounded-sm px-3 text-start text-[16.5px] hover:bg-white/6 ${
                  open ? "font-semibold text-admin-text" : "font-medium text-admin-muted hover:text-admin-text"
                }`}
              >
                <span className={`h-[18px] w-1 rounded-sm ${stage.hue.bar} ${open ? "" : "opacity-55"}`} />
                <span>{t(`admin:jobPage.stages.${stage.key}`)}</span>
                <span className={`ms-auto min-w-4 text-[15.5px] ${stage.hue.text}`}>
                  {shown == null ? <span className="inline-block h-4 w-4 animate-pulse rounded-sm bg-white/8 align-middle" /> : <RollingNumber value={shown} />}
                </span>
              </button>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div
                    key="people"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={slide}
                    className="overflow-hidden"
                  >
                    {p.error ? (
                      <div role="alert" className="px-3 pb-2 pt-1 text-[15px] text-admin-muted">
                        {t("admin:jobPage.listError")}{" "}
                        <button type="button" onClick={p.onRetry} className="h-10 text-admin-text underline underline-offset-4">
                          {t("admin:jobPage.retry")}
                        </button>
                      </div>
                    ) : p.isLoading ? (
                      <Skeleton />
                    ) : p.people.length === 0 ? (
                      <p className="px-3 pb-2 pt-1 text-[15px] text-admin-muted">{t(`admin:jobPage.empty.${stage.key}`)}</p>
                    ) : (
                      <ol className="grid gap-px px-1.5">
                        {p.people.map((a) => (
                          <Person
                            key={a.id}
                            id={a.id}
                            name={a.candidate.full_name}
                            ago={formatTimeAgo(a.created_at)}
                            current={a.id === p.selectedId}
                            onSelect={() => p.onSelect(a.id)}
                          />
                        ))}
                      </ol>
                    )}
                    {open && p.sentinel}
                  </motion.div>
                )}
              </AnimatePresence>
              <AnimatePresence initial={false}>
                {receiving && p.arriving && (
                  <motion.ol
                    key="arriving"
                    initial={{ height: 0 }}
                    animate={{ height: "auto" }}
                    exit={{ height: 0, opacity: 0, y: reduced ? 0 : -8 }}
                    transition={slide}
                    className="overflow-hidden px-1.5"
                  >
                    <Person id={p.arriving.id} name={p.arriving.name} ago={p.arriving.ago} fill />
                  </motion.ol>
                )}
              </AnimatePresence>
            </motion.li>
          );
        })}
      </ol>
    </nav>
  );
}
