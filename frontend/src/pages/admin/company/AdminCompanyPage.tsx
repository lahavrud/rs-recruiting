import { useEffect, useRef } from "react";

import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";
import ErrorState from "@/components/ui/ErrorState";
import { buttonClass } from "@/components/ui/interaction";
import Skeleton from "@/components/ui/Skeleton";
import { useJobCounts } from "@/hooks/useJobCounts";
import { usePageTitle } from "@/hooks/usePageTitle";

import CompanyDetailsForm from "./components/CompanyDetailsForm";
import CompanyHeader from "./components/CompanyHeader";
import CompanyJobs from "./components/CompanyJobs";
import DeleteCompany from "./components/DeleteCompany";
import { useCompanyPage } from "./useCompanyPage";

const PAGE_CLS = "mx-auto w-full max-w-[1080px] pt-2 sm:pt-6";

/**
 * `/admin/companies/:id` (a company profile's id): one company. Its name, contact person and
 * account (approve or reject while it waits), its jobs with their candidates per stage, its
 * business details edited in place, and its delete behind the typed name.
 */
export default function AdminCompanyPage() {
  const { id } = useParams();
  const profileId = Number(id);
  // Keyed by company, so moving between companies starts from a clean form.
  return Number.isInteger(profileId) && profileId > 0 ? (
    <CompanyPage key={profileId} profileId={profileId} />
  ) : (
    <Missing />
  );
}

function CompanyPage({ profileId }: { profileId: number }) {
  const { t } = useTranslation("admin");
  const navigate = useNavigate();
  const { state, reload, save, approve, reject, remove } = useCompanyPage(profileId);
  const { data: counts } = useJobCounts();
  usePageTitle(
    state.kind === "ready"
      ? state.page.profile.name
      : t("admin:companyPage.titleLoading"),
  );
  // The load-error page has a heading but no title change to focus it (the title is "חברה" while
  // loading too), so it takes focus itself.
  const failedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state.kind === "failed") failedHeading.current?.focus({ preventScroll: true });
  }, [state.kind]);
  const toList = () => navigate("/admin/companies", { replace: true, state: UP_STATE });

  if (state.kind === "missing") return <Missing />;
  if (state.kind === "failed") {
    return (
      <div className={PAGE_CLS}>
        <h1
          ref={failedHeading}
          data-page-heading
          tabIndex={-1}
          className="mb-4 text-title font-semibold text-fg outline-none"
        >
          {t("admin:companyPage.titleLoading")}
        </h1>
        <ErrorState
          variant="plain"
          message={t("admin:companyPage.loadError")}
          onRetry={reload}
        />
      </div>
    );
  }
  if (state.kind === "loading") {
    return (
      <div
        className={PAGE_CLS}
        role="status"
        aria-busy="true"
        aria-label={t("admin:companyPage.loading")}
      >
        <Skeleton shape="line" className="h-5 w-24" />
        <Skeleton shape="line" className="mt-3 h-9 w-72" />
        <Skeleton shape="line" className="mt-4 h-5 w-56" />
        <Skeleton className="mt-12 h-40 w-full" />
      </div>
    );
  }

  const { page } = state;
  return (
    <div className={PAGE_CLS}>
      <CompanyHeader
        page={page}
        onApprove={approve}
        onReject={reject}
        onRejected={toList}
      />
      <CompanyJobs jobs={page.jobs} counts={counts} />
      <CompanyDetailsForm
        profile={page.profile}
        hasAccount={page.account !== "no_account"}
        onSave={save}
      />
      <DeleteCompany page={page} onDelete={remove} onDeleted={toList} />
    </div>
  );
}

/** An id that names no company (deleted, or never was): said plainly, with the way to the list. */
function Missing() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:companyPage.notFound"));
  return (
    <div className="mx-auto w-full max-w-[1080px] py-14">
      {/* The page's one h1 (EmptyState's plain variant renders an h2); usePageTitle focuses it. */}
      <h1 data-page-heading className="text-title font-semibold text-fg outline-none">
        {t("admin:companyPage.notFound")}
      </h1>
      <div className="mt-5">
        <Link
          to="/admin/companies"
          state={UP_STATE}
          className={`${buttonClass({ variant: "link", size: "control-sm" })} -mx-3`}
        >
          {t("admin:companyPage.back")}
        </Link>
      </div>
    </div>
  );
}
