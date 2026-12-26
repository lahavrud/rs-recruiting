import { useTranslation } from "react-i18next";

import Eyebrow from "@/components/ui/Eyebrow";
import StatusBadge from "@/components/ui/StatusBadge";
import { CandidateApplicationState } from "@/types/enums";

// Quiet on purpose: "closed" is a muted neutral, never a danger red, so an
// ended application doesn't read as a rejection notice.
const STATE_COLOR: Record<CandidateApplicationState, string> = {
  [CandidateApplicationState.RECEIVED]: "bg-white/8 text-white/75",
  [CandidateApplicationState.IN_PROCESS]: "bg-copper/10 text-copper",
  [CandidateApplicationState.CLOSED]: "bg-white/5 text-white/50",
  [CandidateApplicationState.HIRED]: "bg-gold/10 text-gold",
};

/** The coarse state of one of the candidate's applications, as a badge. */
export function ApplicationStateBadge({ state }: { state: CandidateApplicationState }) {
  const { t } = useTranslation("candidate");
  return (
    <StatusBadge
      label={t(`candidate:applications.state.${state}.label`)}
      colorCls={STATE_COLOR[state]}
    />
  );
}

/** The detail page's state block: the badge plus a one-line explanation. */
export function ApplicationStateSection({ state }: { state: CandidateApplicationState }) {
  const { t } = useTranslation("candidate");
  return (
    <section className="mt-6 rounded-xl border border-white/8 bg-card p-6">
      <Eyebrow>{t("candidate:applications.state.eyebrow")}</Eyebrow>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <ApplicationStateBadge state={state} />
        <p className="text-sm text-white/65">
          {t(`candidate:applications.state.${state}.note`)}
        </p>
      </div>
    </section>
  );
}
