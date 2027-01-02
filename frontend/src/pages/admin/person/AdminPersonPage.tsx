import { useEffect, useRef } from "react";

import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { UP_STATE } from "@/components/layout/routeDirection";
import ErrorState from "@/components/ui/ErrorState";
import { buttonClass } from "@/components/ui/interaction";
import Skeleton from "@/components/ui/Skeleton";
import { usePageTitle } from "@/hooks/usePageTitle";

import DeletePerson from "./components/DeletePerson";
import PersonApplications from "./components/PersonApplications";
import PersonCv from "./components/PersonCv";
import PersonHeader from "./components/PersonHeader";
import PersonHistory from "./components/PersonHistory";
import { candidatesListPath } from "./personUtils";
import { usePersonHistory, usePersonPage } from "./usePersonPage";

const PAGE_CLS = "mx-auto w-full max-w-[1080px] pt-2 sm:pt-6";

/**
 * `/admin/candidates/:id`: one person. Who they are and how to reach them, the CV on file, every
 * application with its stage, notes and CV, their history (consent, CV changes, each move) and,
 * last, the privacy delete behind their typed name.
 */
export default function AdminPersonPage() {
  const { id } = useParams();
  const personId = Number(id);
  // Keyed by person, so moving between people starts clean.
  return Number.isInteger(personId) && personId > 0 ? <PersonPage key={personId} id={personId} /> : <Missing />;
}

function PersonPage({ id }: { id: number }) {
  const { t } = useTranslation("admin");
  const navigate = useNavigate();
  const location = useLocation();
  const { state, reload, replaced, erase } = usePersonPage(id);
  const history = usePersonHistory(id);
  usePageTitle(state.kind === "ready" ? state.person.full_name : t("admin:person.titleLoading"));
  // The load-error page has a heading but no title change to focus it, so it takes focus itself.
  const failedHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (state.kind === "failed") failedHeading.current?.focus({ preventScroll: true });
  }, [state.kind]);
  const toList = () => navigate(candidatesListPath(location.state), { replace: true, state: UP_STATE });

  if (state.kind === "missing") return <Missing />;
  if (state.kind === "failed") {
    return (
      <div className={PAGE_CLS}>
        <h1 ref={failedHeading} data-page-heading tabIndex={-1} className="mb-4 text-title font-semibold text-fg outline-none">
          {t("admin:person.titleLoading")}
        </h1>
        <ErrorState variant="plain" message={t("admin:person.loadError")} onRetry={reload} />
      </div>
    );
  }
  if (state.kind === "loading") {
    return (
      <div className={PAGE_CLS} role="status" aria-busy="true" aria-label={t("admin:person.loading")}>
        <Skeleton shape="line" className="h-5 w-24" />
        <Skeleton shape="line" className="mt-3 h-9 w-72" />
        <Skeleton shape="line" className="mt-4 h-5 w-56" />
        <Skeleton className="mt-12 h-40 w-full" />
      </div>
    );
  }

  const { person, applications } = state;
  return (
    <div className={PAGE_CLS}>
      <PersonHeader person={person} />
      <PersonCv person={person} />
      <PersonApplications person={person} applications={applications} onReplaced={replaced} />
      <PersonHistory history={history} />
      {!person.is_deleted && <DeletePerson person={person} onDelete={erase} onDeleted={toList} />}
    </div>
  );
}

/** An id that names no one (purged, or never was): said plainly, with the way to the list. */
function Missing() {
  const { t } = useTranslation("admin");
  usePageTitle(t("admin:person.notFound"));
  const { state } = useLocation();
  return (
    <div className="mx-auto w-full max-w-[1080px] py-14">
      <h1 data-page-heading className="text-title font-semibold text-fg outline-none">
        {t("admin:person.notFound")}
      </h1>
      <div className="mt-5">
        <Link to={candidatesListPath(state)} state={UP_STATE} className={`${buttonClass({ variant: "link", size: "control-sm" })} -mx-3`}>
          {t("admin:person.back")}
        </Link>
      </div>
    </div>
  );
}
