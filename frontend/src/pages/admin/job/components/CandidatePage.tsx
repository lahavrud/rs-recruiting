import { useEffect, useRef } from "react";

import { useIsPresent } from "motion/react";
import { useTranslation } from "react-i18next";

import { TITLE_TYPE_CLS } from "@/components/admin/patterns/pageTitleStyles";
import { stageByKey, stageLabelKey, stageOf } from "@/components/admin/workspace/workspaceStages";
import Icon from "@/components/ui/Icon";
import { pressGive } from "@/components/ui/interaction";
import type { ApplicationWithDetails } from "@/types/candidates";
import type { ApplicationStatus } from "@/types/enums";
import { formatTimeAgo } from "@/utils/formatDate";

import { resumeOf } from "../jobPageUtils";
import AnswersLine from "./AnswersLine";
import ApplicationRecord from "./ApplicationRecord";
import ContactIcons from "./ContactIcons";
import NextOffer, { type NextOfferTarget } from "./NextOffer";
import OtherApplications from "./OtherApplications";
import ReplaceResume from "./ReplaceResume";
import ResumePaper from "./ResumePaper";
import Verdict from "./Verdict";

import type { MoveOptions } from "../useStageFlow";

interface Props {
  app: ApplicationWithDetails;
  isWide: boolean;
  offer: NextOfferTarget | null;
  /** Changes when focus should move to this candidate's name (after an action advanced the page). */
  focusNonce: number;
  onBack: () => void;
  /** A declined candidate can be reopened (the job still takes candidates). */
  canReopen: boolean;
  /** The admin replaced the CV: the updated application. */
  onReplaced: (app: ApplicationWithDetails) => void;
  onMove: (to: ApplicationStatus, options?: MoveOptions) => Promise<void>;
  onSettled: () => boolean;
}

/**
 * The page of one candidate, read top to bottom: the name as the one headline,
 * who they are, the decision (sticky), the form answers in one line, the CV on
 * paper, then the record. On a phone the decision lives in a fixed bar owned by
 * the job page, so it does not fade with this page. A page that is fading out
 * is inert and keeps what it showed.
 */
export default function CandidatePage({ app, isWide, offer, focusNonce, onBack, canReopen, onReplaced, onMove, onSettled }: Props) {
  const { t } = useTranslation("admin");
  const present = useIsPresent();
  const heading = useRef<HTMLHeadingElement>(null);
  const c = app.candidate;
  const stage = stageByKey(stageOf(app.status));

  useEffect(() => {
    if (focusNonce > 0) heading.current?.focus({ preventScroll: true });
  }, [focusNonce]);

  return (
    <article aria-label={c.full_name} inert={!present} className="mx-auto max-w-[768px] pb-24">
      {!isWide && (
        <div className="mt-1 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className={`-mx-2 inline-flex h-10 items-center gap-1.5 rounded-sm px-2 text-body text-fg-muted hover:bg-wash-hover hover:text-fg active:bg-wash-selected ${pressGive}`}
          >
            <Icon name="back" size="md" />
            {t("admin:jobPage.backToStages")}
          </button>
          <span className={`text-body font-medium ${stage.hue.text}`}>{t(stageLabelKey(stage.key))}</span>
        </div>
      )}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 pt-3 wide:pt-8">
        {/* A record title (the h1 is the job): the page-title type, so the name reads as it does on the person's own page.
            The name is its own direction (`dir="auto"` on an isolated span), so a Latin name keeps its
            punctuation in place and the heading keeps the column's start edge. */}
        <h2 ref={heading} tabIndex={-1} className={`${TITLE_TYPE_CLS} outline-none`}>
          <span dir="auto">{c.full_name}</span>
        </h2>
        <div className="max-wide:order-last max-wide:col-span-2 max-wide:mt-2">
          <ContactIcons app={app} />
        </div>
        <div className="col-span-full flex flex-wrap items-baseline gap-x-5 gap-y-1 text-body text-fg-muted">
          <span>{t("admin:jobPage.applied", { when: formatTimeAgo(app.created_at) })}</span>
          <OtherApplications candidateId={app.candidate_id} applicationId={app.id} />
        </div>
      </header>

      {isWide && <Verdict app={app} canReopen={canReopen} onMove={onMove} onSettled={onSettled} />}
      <div className="empty:hidden">{offer && <NextOffer target={offer} />}</div>

      <AnswersLine app={app} />
      <div className="mt-4">
        <ResumePaper resumePath={resumeOf(app)} name={c.full_name} isWide={isWide} />
        <ReplaceResume app={app} hasResume={resumeOf(app) != null} onReplaced={onReplaced} />
      </div>
      <ApplicationRecord app={app} />
    </article>
  );
}
