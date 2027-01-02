import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { isPendingApproval, splitJobs, totalNew } from "@/components/admin/workspace/jobCounts";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import ErrorState from "@/components/ui/ErrorState";
import Icon from "@/components/ui/Icon";
import { useJobCounts } from "@/hooks/useJobCounts";
import { usePageTitle } from "@/hooks/usePageTitle";
import { usePendingCompanies } from "@/hooks/usePendingCompanies";
import { useToast } from "@/hooks/useToast";
import { preloadJobPage } from "@/pages/admin/job/preloadJobPage";

import JobFormDialog from "../jobForm/JobFormDialog";
import HomeHeading from "./components/HomeHeading";
import JobLedger, { LedgerTabs } from "./components/JobLedger";
import LedgerSkeleton from "./components/LedgerSkeleton";

import type { LedgerTab } from "./homeUtils";

/**
 * Admin home: the jobs, ordered by what needs attention, each with its stage
 * counts and the names of candidates waiting for a first look. Searching for
 * a person lives in the admin header, on every screen.
 */
export default function AdminHomePage() {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  // The tab names the page (what the sidebar link says), not the clock-driven greeting h1,
  // which takes the focus on arrival.
  usePageTitle(t("admin:home.title"));
  // The tab is in the URL (`?tab=closed`), so a link (or a removed route's redirect) can open it.
  const [params, setParams] = useSearchParams();
  const tab: LedgerTab = params.get("tab") === "closed" ? "closed" : "open";
  const setTab = (next: LedgerTab) => setParams(next === "closed" ? { tab: "closed" } : {}, { replace: true });
  const [isCreating, setIsCreating] = useState(false);

  const { data, loading, error, reload } = useJobCounts();
  // One clock per render, for everything that splits new candidates from long-waiting
  // ones (the status line, the order and the rows), so they can never disagree.
  const now = new Date();
  const parts = data ? splitJobs(data, now) : null;
  // Companies waiting for approval, for the status line. It waits for this answer too, so
  // the line is written once; a failed load leaves the companies out rather than hold it.
  const companies = usePendingCompanies();
  const companiesSettled = companies.data != null || companies.error != null;

  // Warm the job page chunk, so opening a job shows the page, not a fallback.
  useEffect(() => {
    preloadJobPage();
  }, []);

  const newJobButton = (
    <Button variant="secondary" size="control-sm" className="gap-2" onClick={() => setIsCreating(true)}>
      <Icon name="add" size="sm" />
      {t("admin:home.newJob")}
    </Button>
  );

  let body;
  if (error != null) {
    body = (
      <ErrorState
        variant="plain"
        message={t("admin:home.error")}
        retryLabel={t("admin:home.retry")}
        onRetry={reload}
      />
    );
  } else if (loading || !parts) {
    body = <LedgerSkeleton />;
  } else if (tab === "open" && parts.open.length === 0) {
    body = (
      <EmptyState
        variant="plain"
        headline={t("admin:home.empty.openHeadline")}
        description={t("admin:home.empty.openBody")}
      />
    );
  } else if (tab === "closed" && parts.closed.length === 0) {
    body = (
      <EmptyState
        variant="plain"
        headline={t("admin:home.empty.closedHeadline")}
        description={t("admin:home.empty.closedBody")}
      />
    );
  } else {
    body = <JobLedger tab={tab} now={now} {...parts} />;
  }

  return (
    <div className="mx-auto max-w-[1180px] pb-16 pt-2 sm:pt-6">
      <HomeHeading
        totals={data && companiesSettled ? totalNew(data, now) : null}
        pendingIds={data ? data.filter(isPendingApproval).map((j) => j.job_id) : []}
        pendingCompanies={companies.data}
        failed={error != null}
      />
      <LedgerTabs
        tab={tab}
        onTab={setTab}
        openCount={parts?.open.length ?? null}
        closedCount={parts?.closed.length ?? null}
        actions={newJobButton}
        failed={error != null}
      />
      {body}
      <JobFormDialog
        mode="create"
        open={isCreating}
        onClose={() => setIsCreating(false)}
        onCreated={() => {
          setIsCreating(false);
          reload();
          toast.success(t("admin:jobs.createdToast"));
        }}
        onError={() => toast.error(t("admin:jobs.errors.createFailed"))}
      />
    </div>
  );
}
