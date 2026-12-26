import { useEffect, useRef } from "react";

import { useIsPresent } from "motion/react";
import { useTranslation } from "react-i18next";

import { stageByKey, stageLabelKey, stageOf } from "@/components/admin/workspace/workspaceStages";
import { pressGive } from "@/components/ui/interaction";
import type { ApplicationWithDetails } from "@/types/candidates";
import type { ApplicationStatus } from "@/types/enums";
import { formatTimeAgo } from "@/utils/formatDate";

import AnswersLine from "./AnswersLine";
import ApplicationRecord from "./ApplicationRecord";
import ContactIcons from "./ContactIcons";
import NextOffer, { type NextOfferTarget } from "./NextOffer";
import OtherApplications from "./OtherApplications";
import ResumePaper from "./ResumePaper";
import Verdict from "./Verdict";

interface Props {
  app: ApplicationWithDetails;
  isWide: boolean;
  offer: NextOfferTarget | null;
  /** Changes when focus should move to this candidate's name (after an action advanced the page). */
  focusNonce: number;
  onBack: () => void;
  onMove: (to: ApplicationStatus) => Promise<void>;
  onSettled: () => boolean;
}

/**
 * The page of one candidate, read top to bottom: the name as the one headline,
 * who they are, the decision (sticky), the form answers in one line, the CV on
 * paper, then the record. On a phone the decision lives in a fixed bar owned by
 * the job page, so it does not fade with this page. A page that is fading out
 * is inert and keeps what it showed.
 */
export default function CandidatePage({ app, isWide, offer, focusNonce, onBack, onMove, onSettled }: Props) {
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
            className={`-mx-2 inline-flex h-10 items-center gap-1.5 rounded-sm px-2 text-[15px] text-admin-muted hover:bg-wash-hover hover:text-admin-text active:bg-wash-selected ${pressGive}`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] fill-none stroke-current stroke-[1.7]" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
            {t("admin:jobPage.backToStages")}
          </button>
          <span className={`text-[15px] font-medium ${stage.hue.text}`}>{t(stageLabelKey(stage.key))}</span>
        </div>
      )}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 pt-3 wide:pt-8">
        <h1
          ref={heading}
          tabIndex={-1}
          className="text-[29px] leading-tight font-bold text-admin-text outline-none wide:text-[40px]"
        >
          {c.full_name}
        </h1>
        <div className="max-wide:order-last max-wide:col-span-2 max-wide:mt-2">
          <ContactIcons app={app} />
        </div>
        {c.resume_summary && <p className="col-span-full text-[17px] leading-relaxed text-admin-muted wrap-anywhere">{c.resume_summary}</p>}
        <div className="col-span-full flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[15px] text-admin-muted">
          <span>{t("admin:jobPage.applied", { when: formatTimeAgo(app.created_at) })}</span>
          <OtherApplications candidateId={app.candidate_id} applicationId={app.id} />
        </div>
      </header>

      {isWide && <Verdict app={app} onMove={onMove} onSettled={onSettled} />}
      <div className="empty:hidden">{offer && <NextOffer target={offer} />}</div>

      <AnswersLine app={app} />
      <div className="mt-4">
        <ResumePaper resumePath={c.resume_path} name={c.full_name} isWide={isWide} />
      </div>
      <ApplicationRecord app={app} />
    </article>
  );
}
