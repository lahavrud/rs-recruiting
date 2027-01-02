import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";

import { animate, AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import RollingNumber from "@/components/admin/workspace/RollingNumber";
import { JOB_STAGES, stageLabelKey, type JobStageKey } from "@/components/admin/workspace/workspaceStages";
import { interactiveRow, pressGive } from "@/components/ui/interaction";
import Skeleton from "@/components/ui/Skeleton";
import { ACCORDION, calm, SETTLE } from "@/design/motion";
import type { ApplicationWithDetails } from "@/types/candidates";
import { formatTimeAgo } from "@/utils/formatDate";


import { flyerLayer } from "../flyerLayer";
import { TRAVEL_MS } from "../jobChoreography";

/** The name that has just been moved: where it was, and the stage it is going to. */
export interface Arriving {
  id: number;
  name: string;
  ago: string;
  from: JobStageKey;
  /** Index the row had in its list, and its box on screen, so the gap and the flight start there. */
  fromIndex: number;
  fromRect: { top: number; left: number; width: number; height: number };
  to: JobStageKey;
}

/** Asked by the page's move flow: where a row is on screen right now. */
export interface StageColumnHandle {
  measure: (id: number) => Arriving["fromRect"] | null;
}

interface Props {
  ref?: Ref<StageColumnHandle>;
  /** Per-stage count, or null while nothing is known yet. */
  counts: Record<JobStageKey, number | null>;
  openStage: JobStageKey;
  people: ApplicationWithDetails[];
  isLoading: boolean;
  error: boolean;
  selectedId: number | null;
  arriving: Arriving | null;
  /** Move focus to this candidate's row (phone: back from a candidate). */
  restoreFocus: { id: number; nonce: number } | null;
  onPickStage: (key: JobStageKey) => void;
  onSelect: (id: number) => void;
  onRetry: () => void;
  sentinel: ReactNode;
}

const SKELETON_MAX = 8;
/** How far the slot of an arrived name lifts as it closes. */
const LIFT_PX = 8;
const SKELETON_DEFAULT = 3;
/** The gap left by a row closes this long after its name has set off. */
const GAP_CLOSE_DELAY_S = 0.06;
/** Fallback when the destination header cannot be found: the last stretch of the flight, in px. */
const ROW = "flex min-h-11 w-full items-baseline justify-between gap-3 rounded-sm px-3 py-2.5 text-start";

/**
 * A name in the list. The name is its own direction, isolated inside the RTL row (`dir="auto"` on
 * an inline span, not on the row or the flex item), so a Latin name keeps its trailing period at
 * its end while the row, and a wrapped name's lines, stay aligned to the start. A single long word
 * breaks (`wrap-anywhere`, with `min-w-0` so the flex item may shrink) instead of running past the
 * column at ~920px.
 */
function PersonName({ name, className = "" }: { name: string; className?: string }) {
  return (
    <span className={`min-w-0 text-body leading-snug text-fg wrap-anywhere ${className}`}>
      <span dir="auto">{name}</span>
    </span>
  );
}

function Person({
  name,
  ago,
  current,
  onSelect,
  slot,
  hidden,
  register,
}: {
  name: string;
  ago: string;
  current?: boolean;
  onSelect?: () => void;
  /** The place a travelling name lands in; filled, and hidden until it lands. */
  slot?: boolean;
  hidden?: boolean;
  /** Hands the row's button to the column, which measures rows and finds slots. */
  register?: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <li>
      <button
        type="button"
        ref={register}
        onClick={onSelect}
        tabIndex={onSelect ? 0 : -1}
        aria-hidden={onSelect ? undefined : true}
        aria-current={current ? "true" : undefined}
        style={hidden ? { visibility: "hidden" } : undefined}
        className={`${ROW} ${slot ? "bg-surface-row" : current ? `bg-wash-selected ${pressGive}` : interactiveRow}`}
      >
        <PersonName name={name} className={current ? "font-semibold" : ""} />
        <time className="whitespace-nowrap text-small text-fg-muted">{ago}</time>
      </button>
    </li>
  );
}

/** The name in flight: above the lists, and under the destination header only for its last few px. */
function Flyer({
  arriving,
  findSlot,
  findHead,
}: {
  arriving: Arriving;
  findSlot: () => HTMLElement | null;
  findHead: () => HTMLElement | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [underHeader, setUnderHeader] = useState(false);
  useLayoutEffect(() => {
    const node = el.current;
    const slot = findSlot();
    const head = findHead();
    if (!node || !slot) return;
    const from = arriving.fromRect;
    const controls = animate(0, 1, {
      ...calm(TRAVEL_MS / 1000),
      onUpdate: (p) => {
        // Follow the slot as it opens and the gap above it closes.
        const to = slot.getBoundingClientRect();
        node.style.transform = `translate(${(to.left - from.left) * p}px, ${(to.top - from.top) * p}px)`;
        // Under the destination header as soon as it overlaps it at all.
        const box = { top: from.top + (to.top - from.top) * p, left: to.left, width: from.width, height: from.height };
        setUnderHeader(flyerLayer(box, head?.getBoundingClientRect() ?? null, to) === "under");
      },
    });
    return () => controls.stop();
  }, [arriving, findSlot, findHead]);
  const r = arriving.fromRect;
  return (
    <div
      ref={el}
      aria-hidden="true"
      style={{ top: r.top, left: r.left, width: r.width, height: r.height }}
      className={`${ROW} pointer-events-none fixed ${underHeader ? "z-[5]" : "z-20"} bg-surface-row shadow-admin-lift`}
    >
      <PersonName name={arriving.name} />
      <time className="whitespace-nowrap text-small text-fg-muted">{arriving.ago}</time>
    </div>
  );
}

const STAGGER_MS = 120;

function RowsSkeleton({ rows }: { rows: number }) {
  return (
    <div aria-hidden="true" className="grid gap-px px-1.5">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-11" delayMs={i * STAGGER_MS} />
      ))}
    </div>
  );
}

/**
 * A part of the column that opens and closes: its height glides with the
 * accordion. Under reduced motion it is a plain element, mounted and removed in
 * the same commit as the stage switch: an exit animation, even a zero-length
 * one, keeps the old part until a later frame while the new one starts at zero
 * height, so for a frame or two no list was open at all.
 */
function Unfold({
  show,
  reduced,
  fade,
  lift,
  className,
  children,
}: {
  show: boolean;
  reduced: boolean | null;
  /** Fades with its height, both ways. */
  fade?: boolean;
  /** Lifts away as it closes (the slot an arrived name leaves). */
  lift?: boolean;
  className: string;
  children: ReactNode;
}) {
  if (reduced) return show ? <div className={className}>{children}</div> : null;
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          initial={{ height: 0, ...(fade ? { opacity: 0 } : {}) }}
          animate={{ height: "auto", ...(fade ? { opacity: 1 } : {}) }}
          exit={{ height: 0, ...(fade || lift ? { opacity: 0 } : {}), ...(lift ? { y: -LIFT_PX } : {}) }}
          transition={ACCORDION}
          className={className}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * One column that is both the stage tabs and the list: every stage is a row
 * with its hue and count; the open one unfolds to the candidates in it. The
 * headers sit above the rows (z-10) so a name travelling to its stage slides
 * under the destination header at the end of its flight. Nothing animates on
 * first data: the skeleton has as many rows as the cached count says.
 */
export default function StageColumn({ ref, ...p }: Props) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const nav = useRef<HTMLElement>(null);
  // Row buttons by candidate id, and the slot a travelling name lands in.
  const rowEls = useRef(new Map<number, HTMLElement>());
  const slotEl = useRef<HTMLElement | null>(null);
  const headEls = useRef(new Map<JobStageKey, HTMLElement>());
  const findSlot = useCallback(() => slotEl.current, []);
  const arrivingTo = p.arriving?.to;
  const findHead = useCallback(() => (arrivingTo ? (headEls.current.get(arrivingTo) ?? null) : null), [arrivingTo]);
  useImperativeHandle(ref, () => ({
    measure: (id) => {
      const el = rowEls.current.get(id);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, left: r.left, width: r.width, height: r.height };
    },
  }));
  const [landed, setLanded] = useState<number | null>(null);

  useEffect(() => {
    if (!p.arriving) return;
    const id = setTimeout(() => setLanded(p.arriving?.id ?? null), TRAVEL_MS);
    return () => clearTimeout(id);
  }, [p.arriving]);

  useEffect(() => {
    if (p.restoreFocus) rowEls.current.get(p.restoreFocus.id)?.focus();
  }, [p.restoreFocus]);

  const skeletonRows = Math.min(SKELETON_MAX, Math.max(1, p.counts[p.openStage] ?? SKELETON_DEFAULT));
  return (
    <nav ref={nav} aria-label={t("admin:jobPage.stagesLabel")} className="min-w-0">
      <ol className="grid gap-1">
        {JOB_STAGES.map((stage) => {
          const isOpen = stage.key === p.openStage;
          const raw = p.counts[stage.key];
          const shown = raw == null ? null : raw - (p.arriving?.to === stage.key ? 1 : 0);
          const receiving = p.arriving?.to === stage.key && !isOpen;
          const a = p.arriving;
          const rows = p.people.map((person) => (
            <Person
              key={person.id}
              register={(el) => {
                if (el) rowEls.current.set(person.id, el);
                else rowEls.current.delete(person.id);
              }}
              name={person.candidate.full_name}
              ago={formatTimeAgo(person.created_at)}
              current={person.id === p.selectedId}
              onSelect={() => p.onSelect(person.id)}
            />
          ));
          // The gap of the row that left stays until its name has set off, then closes.
          if (a && a.from === stage.key && isOpen && !p.people.some((x) => x.id === a.id)) {
            rows.splice(
              Math.min(a.fromIndex, rows.length),
              0,
              <motion.li
                key="gap"
                aria-hidden="true"
                initial={{ height: a.fromRect.height }}
                animate={{ height: 0 }}
                transition={{ ...SETTLE, delay: GAP_CLOSE_DELAY_S }}
              />,
            );
          }
          return (
            <li key={stage.key} className={`rounded-sm ${isOpen || receiving ? stage.hue.wash : ""} ${isOpen ? "pb-1.5" : ""}`}>
              <button
                type="button"
                data-stage-head={stage.key}
                ref={(el) => {
                  if (el) headEls.current.set(stage.key, el);
                  else headEls.current.delete(stage.key);
                }}
                aria-expanded={isOpen}
                onClick={() => p.onPickStage(stage.key)}
                className={`relative z-10 flex h-12 w-full items-center gap-3 rounded-sm px-3 text-start text-lead ${interactiveRow} ${
                  isOpen ? "font-semibold text-fg" : "font-medium text-fg-muted hover:text-fg"
                }`}
              >
                {/* The bar belongs to its header and rides with it as the accordion moves; nothing crosses other rows. */}
                <span
                  data-indicator={isOpen ? "stage" : undefined}
                  className={`h-[18px] w-1 rounded-sm transition-opacity duration-150 ${stage.hue.bar} ${isOpen ? "" : "opacity-55"}`}
                />
                <span>{t(stageLabelKey(stage.key))}</span>
                <span className={`ms-auto min-w-4 text-body ${stage.hue.text}`}>
                  {shown == null ? (
                    <Skeleton as="span" className="inline-block h-4 w-4 align-middle" />
                  ) : (
                    <RollingNumber value={shown} />
                  )}
                </span>
              </button>
              <Unfold show={isOpen} reduced={reduced} fade className="overflow-hidden">
                {p.error ? (
                  <div role="alert" className="px-3 pb-2 pt-1 text-body text-fg-muted">
                    {t("admin:jobPage.listError")}{" "}
                    <button type="button" onClick={p.onRetry} className={`h-10 text-fg underline underline-offset-4 ${pressGive}`}>
                      {t("admin:jobPage.retry")}
                    </button>
                  </div>
                ) : p.isLoading ? (
                  <RowsSkeleton rows={skeletonRows} />
                ) : rows.length === 0 ? (
                  <p className="px-3 pb-2 pt-1 text-body text-fg-muted">{t(`admin:jobPage.empty.${stage.key}`)}</p>
                ) : (
                  <ol className="grid gap-px px-1.5">{rows}</ol>
                )}
                {p.sentinel}
              </Unfold>
              <Unfold show={receiving && a != null} reduced={reduced} lift className="overflow-hidden px-1.5">
                {a && (
                  <ol>
                    <Person name={a.name} ago={a.ago} slot hidden={landed !== a.id} register={(el) => (slotEl.current = el)} />
                  </ol>
                )}
              </Unfold>
            </li>
          );
        })}
      </ol>
      {p.arriving && landed !== p.arriving.id && <Flyer arriving={p.arriving} findSlot={findSlot} findHead={findHead} />}
    </nav>
  );
}
