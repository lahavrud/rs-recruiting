import type { MouseEvent } from "react";

import { useTranslation } from "react-i18next";

import SortableColumnHeader from "@/components/admin/SortableColumnHeader";
import DropdownMenu, {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/DropdownMenu";
import InfiniteScrollFooter from "@/components/ui/InfiniteScrollFooter";
import KebabButton from "@/components/ui/KebabButton";
import ResumeButton from "@/components/ui/ResumeViewer";
import StatusBadge from "@/components/ui/StatusBadge";
import { interactive } from "@/design/interactive";
import type { SortOrder } from "@/hooks/useColumnSort";
import type { CandidateAdminRead } from "@/types/candidates";
import { formatDate } from "@/utils/formatDate";
import { sanitizeLinkedInUrl } from "@/utils/validators";

interface CandidatesTableProps {
  candidates: CandidateAdminRead[];
  sort: "name" | "created_at";
  order: SortOrder;
  onSort: (column: "name" | "created_at") => void;
  onView: (c: CandidateAdminRead) => void;
  onDelete: (c: CandidateAdminRead) => void;
  sentinelRef: (node: HTMLElement | null) => void;
  isFetchingMore: boolean;
}

/**
 * A cell's click opens the row, except when it comes from a control in the cell or from its
 * portal (a menu renders outside the cell but bubbles through React): those stay their own.
 */
function keepFromRow(e: MouseEvent<HTMLElement>) {
  const target = e.target as Element;
  if (!e.currentTarget.contains(target) || target.closest("a,button,[role=button]")) e.stopPropagation();
}

export default function CandidatesTable({
  candidates,
  sort,
  order,
  onSort,
  onView,
  onDelete,
  sentinelRef,
  isFetchingMore,
}: CandidatesTableProps) {
  const { t } = useTranslation("admin");

  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border border-white/8 bg-card md:block">
        <table className="min-w-full divide-y divide-white/6 text-sm">
          <thead className="bg-well text-xs font-medium uppercase tracking-wide text-white/50">
            <tr>
              <th
                className="px-4 py-3 text-start"
                aria-sort={
                  sort === "name" ? (order === "asc" ? "ascending" : "descending") : undefined
                }
              >
                <SortableColumnHeader
                  label={t("admin:candidates.table.name")}
                  active={sort === "name"}
                  order={order}
                  onClick={() => onSort("name")}
                />
              </th>
              <th className="px-4 py-3 text-start">
                {t("admin:candidates.table.phone")}
              </th>
              <th className="px-4 py-3 text-start">
                {t("admin:candidates.table.resume")}
              </th>
              <th className="px-4 py-3 text-start">
                {t("admin:candidates.table.linkedin")}
              </th>
              <th
                className="px-4 py-3 text-start"
                aria-sort={
                  sort === "created_at"
                    ? order === "asc"
                      ? "ascending"
                      : "descending"
                    : undefined
                }
              >
                <SortableColumnHeader
                  label={t("admin:candidates.table.date")}
                  active={sort === "created_at"}
                  order={order}
                  onClick={() => onSort("created_at")}
                />
              </th>
              <th className="px-4 py-3 text-end">
                <span className="sr-only">{t("admin:candidates.table.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/6">
            {candidates.map((c) => (
              <tr
                key={c.id}
                onClick={() => onView(c)}
                className={c.is_deleted ? `${interactive.tableRow} opacity-45` : interactive.tableRow}
              >
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {/* The row opens on click; this is its keyboard way in. */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onView(c);
                      }}
                      className={`text-start font-medium text-fg ${interactive.link}`}
                    >
                      {c.full_name}
                    </button>
                    {c.is_deleted && (
                      <StatusBadge
                        label={t("admin:candidates.statusDeleted")}
                        variant="danger"
                      />
                    )}
                    {!c.is_deleted && c.has_account && (
                      <StatusBadge
                        label={t("admin:candidates.statusAccount")}
                        variant="success"
                      />
                    )}
                  </div>
                  {/* The stored address is the synthetic deleted-<id>@deleted — not
                      something an admin should read as a real contact. */}
                  <p className="text-xs text-white/50">
                    {c.is_deleted ? t("admin:candidates.deletedSubtitle") : c.email}
                  </p>
                </td>
                <td className="px-4 py-3 text-white/60">
                  {c.phone ? <span dir="ltr">{c.phone}</span> : <span className="text-white/50">—</span>}
                </td>
                <td className="px-4 py-3" onClick={keepFromRow}>
                  {c.resume_path ? (
                    <ResumeButton
                      resumePath={c.resume_path}
                      candidateName={c.full_name}
                      label={t("admin:candidates.table.resume")}
                    />
                  ) : (
                    <span className="text-white/50">
                      {t("admin:candidates.noFile")}
                    </span>
                  )}
                </td>
                <td className="px-4 py-3" onClick={keepFromRow}>
                  {c.linkedin_url ? (
                    <a
                      href={sanitizeLinkedInUrl(c.linkedin_url)}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t("common:labelFor", { label: "LinkedIn", name: c.full_name })}
                      className="text-copper hover:text-gold"
                    >
                      LinkedIn <span aria-hidden="true">↗</span>
                    </a>
                  ) : (
                    <span className="text-white/50">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-white/50">{formatDate(c.created_at)}</td>
                <td className="px-4 py-3 text-end" onClick={keepFromRow}>
                  <DropdownMenu
                    ariaLabel={t("common:moreFor", { name: c.full_name })}
                    trigger={<KebabButton size="sm" />}
                  >
                    <DropdownMenuItem onSelect={() => onView(c)}>
                      {t("admin:candidates.viewAction")}
                    </DropdownMenuItem>
                    {!c.is_deleted && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="danger" onSelect={() => onDelete(c)}>
                          {t("admin:candidates.deleteAction")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenu>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <InfiniteScrollFooter sentinelRef={sentinelRef} isFetchingMore={isFetchingMore} />
    </>
  );
}
