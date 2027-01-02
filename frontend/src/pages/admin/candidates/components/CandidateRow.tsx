import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router-dom";

import RowMenu from "@/components/admin/patterns/RowMenu";
import { DropdownMenuItem } from "@/components/ui/DropdownMenu";
import Icon from "@/components/ui/Icon";
import { interactive } from "@/design/interactive";
import type { PersonEntryState } from "@/pages/admin/person/personUtils";
import type { CandidateListRow } from "@/types/candidates";
import { formatDateLong } from "@/utils/formatDate";

import CandidateApplications from "./CandidateApplications";
import CandidateContact from "./CandidateContact";
import MatchLine from "./MatchLine";

/** Columns shared by the list's header and its rows, so they align. */
export const CANDIDATE_COLS = "wide:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)_8.5rem_2.5rem] wide:gap-x-8";

/**
 * One person: name (opens their page), a line with the CV and the last activity, the search's
 * "why" when it matched in the CV or a job title, a link per application, the contact icons and
 * a row menu. A grid row from 900px; stacked on a phone.
 */
export default function CandidateRow({
  row,
  query,
  onOpen,
  onErase,
}: {
  row: CandidateListRow;
  /** The search text, to emphasise the hit in the match line. */
  query: string;
  onOpen: (id: number) => void;
  onErase: (row: CandidateListRow) => void;
}) {
  const { t } = useTranslation(["admin", "common"]);
  // The list's search and filters travel with the link, so the person page's back link returns here.
  const entry: PersonEntryState = { listSearch: useLocation().search };
  return (
    <li className={`relative grid gap-y-3 border-b border-line py-4 ${interactive.overlay} wide:items-center ${CANDIDATE_COLS}`}>
      <div className="min-w-0 pe-10 wide:pe-0">
        {/* This link covers the row (the row opens the person). Only the controls in it (the
            application links, contacts and menu) sit above it; text and gaps open the row. */}
        <Link to={`/admin/candidates/${row.id}`} state={entry} className={`block ${interactive.cover}`}>
          <span dir="auto" className={`text-lead font-medium ${row.is_deleted ? "text-fg-muted" : "text-fg"}`}>
            {row.full_name}
          </span>
          {row.is_deleted && <span className="ms-3 text-meta text-fg-muted">{t("admin:candidatesList.deleted")}</span>}
        </Link>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-small text-fg-muted">
          {row.has_cv ? (
            <span className="inline-flex items-center gap-1">
              <Icon name="cv" size="sm" />
              {t("admin:candidatesList.hasCv")}
            </span>
          ) : (
            !row.is_deleted && <span>{t("admin:candidatesList.noCv")}</span>
          )}
          <span>{t("admin:candidatesList.lastActivity", { date: formatDateLong(row.last_activity) })}</span>
        </p>
        {row.match && <MatchLine match={row.match} query={query} />}
      </div>
      <CandidateApplications applications={row.applications} name={row.full_name} />
      <div className="flex wide:justify-end">
        {!row.is_deleted && <CandidateContact name={row.full_name} phone={row.phone} email={row.email} />}
      </div>
      <div className="absolute end-0 top-3 wide:static wide:flex wide:justify-end">
        <RowMenu label={t("common:moreFor", { name: row.full_name })}>
          <DropdownMenuItem onSelect={() => onOpen(row.id)}>{t("admin:candidatesList.open")}</DropdownMenuItem>
          {!row.is_deleted && (
            <DropdownMenuItem variant="danger" onSelect={() => onErase(row)}>
              {t("admin:candidatesList.erase")}
            </DropdownMenuItem>
          )}
        </RowMenu>
      </div>
    </li>
  );
}
