import { motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import RollingNumber from "./RollingNumber";
import { jobPath, stageCount, WORKSPACE_STAGES } from "./workspaceStages";

interface Props {
  jobId: number;
  counts: Record<string, number>;
  /** "tall": the row of a job that needs work; "slim": a quiet job. */
  variant: "tall" | "slim";
}

const SPRING = { type: "spring", stiffness: 420, damping: 38 } as const;

/**
 * The stage strip: one node per stage, the count inside it, joined by a
 * hairline. A stage with candidates is a link to that stage on the job page;
 * an empty stage is a small dot. Reused by the home ledger (and the job page
 * header if it wants the same picture).
 */
export default function StagePipeline({ jobId, counts, variant }: Props) {
  const { t } = useTranslation("admin");
  const reduce = useReducedMotion();
  const tall = variant === "tall";

  return (
    <div className="pointer-events-none relative z-10 grid grid-cols-4">
      <span
        aria-hidden="true"
        className={`absolute inset-x-[12.5%] top-[18px] h-px ${
          tall
            ? "bg-white/20"
            : "bg-white/16"
        }`}
      />
      {WORKSPACE_STAGES.map((stage) => {
        const n = stageCount(counts, stage);
        const label = t(`admin:workspace.stages.${stage.key}.label`);
        const short = t(`admin:workspace.stages.${stage.key}.short`);
        const caption = (
          <small className="mt-1.5 text-[13px] text-white/65 min-[900px]:hidden">
            {short}
          </small>
        );
        if (n === 0) {
          return (
            <span
              key={stage.key}
              className="relative grid min-h-9 content-start justify-items-center"
            >
              <i
                aria-hidden="true"
                className="m-[14.5px] size-[7px] rounded-full border border-white/16 bg-page"
              />
              {caption}
            </span>
          );
        }
        const isNew = stage.key === "new";
        const size = tall ? "size-9 text-[15px]" : "m-1 size-7 text-[13px]";
        const tone = isNew
          ? "border-gold bg-gold text-ink"
          : tall
            ? "border-white/30 bg-card text-white"
            : "border-white/20 bg-page text-white/75";
        return (
          <Link
            key={stage.key}
            to={jobPath(jobId, { status: stage.linkStatus })}
            aria-label={t("admin:workspace.stageLink", { stage: label, count: n })}
            className="group/node pointer-events-auto relative grid min-h-9 content-start justify-items-center focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-white/35"
          >
            <motion.i
              whileTap={reduce ? undefined : { scale: 0.92 }}
              transition={SPRING}
              className={`grid place-items-center rounded-full border font-bold tabular-nums not-italic transition-colors group-hover/node:border-white/70 ${size} ${tone}`}
            >
              <RollingNumber value={n} />
            </motion.i>
            {caption}
          </Link>
        );
      })}
    </div>
  );
}
