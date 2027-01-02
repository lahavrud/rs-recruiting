import { useTranslation } from "react-i18next";

import ChoiceMenu, { type Choice } from "@/components/admin/patterns/ChoiceMenu";
import ToggleButton from "@/components/admin/patterns/ToggleButton";
import { statusLabelKey } from "@/components/admin/workspace/workspaceStages";
import Button from "@/components/ui/Button";
import { ApplicationStatus } from "@/types/enums";
import type { JobApplicationCounts } from "@/types/jobs";

import { type CandidatesQuery, isNarrowed } from "../candidatesUtils";

const ALL = "all";

/** The filters under the search: stage, job, and the yes/no ones. Each change goes to the URL. */
export default function FilterBar({
  query,
  jobs,
  onChange,
  onClear,
}: {
  query: CandidatesQuery;
  /** Every job, for the job filter; null until they load. */
  jobs: readonly JobApplicationCounts[] | null;
  onChange: (patch: Partial<CandidatesQuery>) => void;
  onClear: () => void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const stages: Choice[] = [
    { value: ALL, label: t("admin:candidatesList.filters.anyStage") },
    ...Object.values(ApplicationStatus).map((status) => ({ value: status, label: t(statusLabelKey(status)) })),
  ];
  const jobChoices: Choice[] = [
    { value: ALL, label: t("admin:candidatesList.filters.anyJob") },
    ...[...(jobs ?? [])]
      .sort((a, b) => a.title.localeCompare(b.title, "he"))
      .map((job) => ({ value: String(job.job_id), label: job.title })),
  ];
  // A job in the URL that isn't in the list (closed and gone, or not loaded yet) still shows as chosen.
  if (query.job != null && !jobChoices.some((c) => c.value === String(query.job))) {
    jobChoices.push({ value: String(query.job), label: t("admin:candidatesList.filters.jobNumber", { id: query.job }) });
  }
  return (
    <div role="group" aria-label={t("admin:candidatesList.filters.label")} className="flex flex-wrap items-center gap-2">
      <ChoiceMenu
        label={t("admin:candidatesList.filters.stage")}
        value={query.stage ?? ALL}
        choices={stages}
        isActive={query.stage != null}
        onChange={(v) => onChange({ stage: v === ALL ? null : (v as ApplicationStatus) })}
      />
      <ChoiceMenu
        label={t("admin:candidatesList.filters.job")}
        value={query.job != null ? String(query.job) : ALL}
        choices={jobChoices}
        isActive={query.job != null}
        // At most the screen less a margin a side: 18rem is most of a 400px phone.
        menuClassName="w-72 max-w-[calc(100vw-1rem)]"
        onChange={(v) => onChange({ job: v === ALL ? null : Number(v) })}
      />
      <ToggleButton pressed={query.hasCv} onPressedChange={(hasCv) => onChange({ hasCv })}>
        {t("admin:candidatesList.filters.hasCv")}
      </ToggleButton>
      <ToggleButton pressed={query.noApplications} onPressedChange={(noApplications) => onChange({ noApplications })}>
        {t("admin:candidatesList.filters.noApplications")}
      </ToggleButton>
      <ToggleButton pressed={query.deleted} onPressedChange={(deleted) => onChange({ deleted })}>
        {t("admin:candidatesList.filters.deleted")}
      </ToggleButton>
      {isNarrowed(query) && (
        <Button variant="quiet" size="control-sm" onClick={onClear}>
          {t("admin:candidatesList.clear")}
        </Button>
      )}
    </div>
  );
}
