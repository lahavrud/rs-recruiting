import { useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import TableSkeleton from "@/components/ui/TableSkeleton";
import { useFetch } from "@/hooks/useFetch";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useToast } from "@/hooks/useToast";
import { getJobApplicationCounts } from "@/services/adminJobs";

import JobCreateDialog from "../components/JobCreateDialog";
import HomeHeading from "./components/HomeHeading";
import JobLedger, { LedgerTabs } from "./components/JobLedger";
import { splitJobs, totalNew, type LedgerTab } from "./homeUtils";

/**
 * Admin home: the jobs, ordered by what needs attention, each with its stage
 * counts and the names of candidates waiting for a first look. Searching for
 * a person lives in the admin header, on every screen.
 */
export default function AdminHomePage() {
  const { t } = useTranslation(["admin", "common"]);
  usePageTitle(t("admin:home.title"));
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState<LedgerTab>("open");
  const [isCreating, setIsCreating] = useState(false);

  const { data, loading, error } = useFetch(getJobApplicationCounts, [reload]);
  const parts = data ? splitJobs(data) : null;

  const newJobButton = (
    <Button size="md" className="h-9 gap-2 py-0" onClick={() => setIsCreating(true)}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[15px] fill-none stroke-current stroke-[1.8]" strokeLinecap="round">
        <path d="M12 5.5v13M5.5 12h13" />
      </svg>
      {t("admin:home.newJob")}
    </Button>
  );

  let body;
  if (error != null) {
    body = (
      <ErrorState
        className="mt-8 rounded-sm!"
        message={t("admin:home.error")}
        onRetry={() => setReload((n) => n + 1)}
      />
    );
  } else if (loading || !parts) {
    body = <TableSkeleton className="mt-8 rounded-sm!" rows={5} columns={4} />;
  } else if (tab === "open" && parts.open.length === 0) {
    body = (
      <EmptyState
        className="mt-8 rounded-sm!"
        eyebrow={t("admin:home.tabs.open")}
        headline={t("admin:home.empty.openHeadline")}
        description={t("admin:home.empty.openBody")}
        action={newJobButton}
      />
    );
  } else if (tab === "closed" && parts.closed.length === 0) {
    body = (
      <EmptyState
        className="mt-8 rounded-sm!"
        eyebrow={t("admin:home.tabs.closed")}
        headline={t("admin:home.empty.closedHeadline")}
        description={t("admin:home.empty.closedBody")}
      />
    );
  } else {
    body = <JobLedger tab={tab} {...parts} />;
  }

  return (
    <div className="mx-auto max-w-[1180px] pb-16 pt-2 sm:pt-6">
      <HomeHeading totals={data ? totalNew(data) : null} />
      <LedgerTabs
        tab={tab}
        onTab={setTab}
        openCount={parts?.open.length ?? 0}
        closedCount={parts?.closed.length ?? 0}
        actions={newJobButton}
      />
      {body}
      <JobCreateDialog
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onCreated={() => {
          setIsCreating(false);
          setReload((n) => n + 1);
          toast.success(t("admin:jobs.createdToast"));
        }}
        onError={() => toast.error(t("admin:jobs.errors.createFailed"))}
      />
    </div>
  );
}
