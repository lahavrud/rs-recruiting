import { useTranslation } from "react-i18next";

import type { ApplicationWithDetails } from "@/types/candidates";
import { ApplicationStatus } from "@/types/enums";
import { formatTimeAgo } from "@/utils/formatDate";

import AnswersLine from "./AnswersLine";
import ContactIcons from "./ContactIcons";
import NextOffer from "./NextOffer";
import OtherApplications from "./OtherApplications";
import ResumePaper from "./ResumePaper";
import Verdict from "./Verdict";

import type { NextOfferTarget } from "./NextOffer";

interface Props {
  app: ApplicationWithDetails;
  isWide: boolean;
  offer: NextOfferTarget | null;
  onBack: () => void;
  onMove: (to: ApplicationStatus) => Promise<void>;
  onSettled: () => void;
}

/**
 * The page of one candidate, read top to bottom: the name as the one headline,
 * who they are, the decision (sticky), the form answers in one line, and the
 * CV on paper. On a phone the decision lives in a fixed bar owned by the job
 * page, so it does not fade with this page.
 */
export default function CandidatePage({ app, isWide, offer, onBack, onMove, onSettled }: Props) {
  const { t } = useTranslation("admin");
  const c = app.candidate;
  return (
    <article aria-label={c.full_name} className="mx-auto max-w-[768px] pb-24">
      {!isWide && (
        <button
          type="button"
          onClick={onBack}
          className="-mx-2 mt-1 inline-flex h-10 items-center gap-1.5 rounded-sm px-2 text-[15px] text-admin-muted hover:text-admin-text"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] fill-none stroke-current stroke-[1.7] rtl:-scale-x-100" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
          {t("admin:jobPage.backToStages")}
        </button>
      )}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1.5 pt-3 sm:pt-8">
        <h1 className="text-[29px] font-bold leading-tight text-admin-text sm:text-[40px]">{c.full_name}</h1>
        <div className="max-sm:order-last max-sm:col-span-2 max-sm:mt-2">
          <ContactIcons app={app} />
        </div>
        {c.resume_summary && (
          <p className="col-span-full text-[17px] leading-relaxed text-admin-muted">{c.resume_summary}</p>
        )}
        <div className="col-span-full flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[15px] text-admin-muted">
          <span>{t("admin:jobPage.applied", { when: formatTimeAgo(app.created_at) })}</span>
          <OtherApplications candidateId={app.candidate_id} applicationId={app.id} />
        </div>
      </header>

      {isWide && <Verdict app={app} onMove={onMove} onSettled={onSettled} />}
      <div role="status" className="empty:hidden">
        {offer && <NextOffer target={offer} />}
      </div>

      <AnswersLine app={app} />
      <div className="mt-4">
        <ResumePaper resumePath={c.resume_path} name={c.full_name} summary={c.resume_summary ?? null} isWide={isWide} />
      </div>
    </article>
  );
}
