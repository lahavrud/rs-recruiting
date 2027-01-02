import { useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import RowMenu from "@/components/admin/patterns/RowMenu";
import { stageByKey } from "@/components/admin/workspace/workspaceStages";
import Button from "@/components/ui/Button";
import CompanyName from "@/components/ui/CompanyName";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { DropdownMenuItem } from "@/components/ui/DropdownMenu";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { interactive } from "@/design/interactive";
import type { PendingCompanyRead } from "@/types/companies";
import { formatDateLong } from "@/utils/formatDate";

import { matchesPendingCompany } from "../companiesUtils";
import CompanyContact from "./CompanyContact";

import type { usePendingCompanyList } from "../usePendingCompanyList";

// Waiting for the admin's approval: the hue jobs waiting for approval wear (the "new" stage's).
const WAITING_HUE = stageByKey("new").hue;
const PENDING_COLS = "wide:grid-cols-[minmax(0,1fr)_8.5rem_auto] wide:gap-x-8";

/**
 * "ממתינות לאישור", above the list while any company is not yet active: those awaiting the
 * admin's approval (counted in the heading, as in the nav badge), then the approved ones whose
 * link is out ("אישור נשלח") or expired unused ("הקישור פג תוקף", approve sends a new one).
 * Approve sends the activation link; reject deletes the registration. The name opens the
 * company's page (the whole row does), which shows everything about it and approves or rejects too.
 */
export default function PendingSection({
  pending,
  loadMoreAt,
  query,
}: {
  pending: Omit<ReturnType<typeof usePendingCompanyList>, "loadMoreAt">;
  /** The list's load-more sentinel. */
  loadMoreAt: (node: HTMLElement | null) => void;
  query: string;
}) {
  const { t } = useTranslation("admin");
  const [rejecting, setRejecting] = useState<PendingCompanyRead | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);
  const { rows, isLoading, error } = pending;

  if (isLoading) {
    return (
      <div role="status" className="mb-10">
        <span className="sr-only">{t("admin:companiesList.loading")}</span>
        <Skeleton className="h-6 w-40" />
        <Skeleton className="mt-4 h-16 w-full" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="mb-10">
        <ErrorState variant="plain" message={t("admin:companies.loadError")} onRetry={pending.reload} />
      </div>
    );
  }
  const shown = rows.filter((row) => matchesPendingCompany(row, query));
  // Searching hides a section with no match: the list below says "no results" once for both.
  if (shown.length === 0) return null;

  const isSent = (row: PendingCompanyRead) => pending.isInvitationSent(row) && !pending.isLinkExpired(row);
  // The heading counts what waits on the admin (the nav badge's number), and, quieter, what waits
  // on the company: approved, link out. Searching, both follow the rows shown.
  const searching = query.trim() !== "";
  const awaiting = searching ? shown.filter((row) => !isSent(row)).length : pending.awaiting;
  const sentCount = (searching ? shown : rows).filter(isSent).length;
  const hasAwaiting = awaiting != null && awaiting > 0;

  return (
    <section aria-labelledby="pending-companies" className="mb-12">
      <h2 id="pending-companies" className="flex items-baseline gap-2.5 text-title font-bold text-fg">
        <span aria-hidden="true" className={`size-2 shrink-0 self-center rounded-full ${WAITING_HUE.bar}`} />
        {t("admin:companies.tabs.pending")}
        {hasAwaiting && (
          <span className={`text-body font-medium tabular-nums ${WAITING_HUE.text}`}>{awaiting}</span>
        )}
        {sentCount > 0 && (
          <span className="text-small font-normal text-fg-muted">
            {/* The dot separates the two counts; with no awaiting number before it, it hung alone. */}
            {hasAwaiting && <span aria-hidden="true" className="me-2">·</span>}
            {t("admin:companiesList.approvalSent", { count: sentCount })}
          </span>
        )}
      </h2>
      <ul className="mt-3 border-t border-line">
          {shown.map((row) => {
            const p = row.company_profile;
            const person = `${p.contact_first_name} ${p.contact_last_name}`.trim();
            const sent = pending.isInvitationSent(row);
            const expired = pending.isLinkExpired(row);
            const busy = pending.approvingId === row.user.id;
            const approveLabel = t(sent || expired ? "admin:companies.resendApprovalAction" : "admin:companies.approveAction");
            return (
              <li
                key={row.user.id}
                className={`relative grid gap-y-3 border-b border-line py-4 ${interactive.overlay} wide:items-center ${PENDING_COLS}`}
              >
                <div className="min-w-0">
                  {/* This link covers the row (the row opens the company); contacts and actions sit above it. */}
                  <Link to={`/admin/companies/${p.id}`} className={`block ${interactive.cover}`}>
                    <CompanyName name={p.name} className="text-lead" />
                  </Link>
                  <p className="mt-0.5 text-small text-fg-muted wrap-anywhere">
                    <span dir="auto">{person}</span>
                    <span className="mx-2" aria-hidden="true">·</span>
                    {t("admin:companiesList.registered", { date: formatDateLong(row.user.created_at) })}
                    {expired ? (
                      <span className="ms-3 text-meta text-fg-muted">{t("admin:companies.linkExpiredNote")}</span>
                    ) : (
                      sent && <span className="ms-3 text-meta text-fg-muted">{t("admin:companies.invitationSentBadge")}</span>
                    )}
                  </p>
                </div>
                <div className="flex wide:justify-end">
                  <CompanyContact companyName={p.name} person={person} mobile={p.contact_mobile_phone} email={p.contact_email || row.user.email} />
                </div>
                <div className="flex items-center gap-2 wide:justify-end">
                  <Button
                    variant={sent || expired ? "secondary" : "primary"}
                    size="control-sm"
                    pending={busy}
                    disabled={pending.approvingId !== null && !busy}
                    onClick={() => void pending.approve(row)}
                    className="relative z-10 max-wide:flex-1"
                    aria-label={t("common:labelFor", { label: approveLabel, name: p.name })}
                  >
                    {approveLabel}
                  </Button>
                  <RowMenu label={t("common:moreFor", { name: p.name })}>
                    <DropdownMenuItem variant="danger" onSelect={() => setRejecting(row)}>
                      {t("admin:companies.rejectAction")}
                    </DropdownMenuItem>
                  </RowMenu>
                </div>
              </li>
            );
          })}
          <li ref={loadMoreAt} aria-hidden="true" />
        </ul>

      <ConfirmDialog
        open={rejecting != null}
        onOpenChange={(open) => {
          if (!open && !isRejecting) setRejecting(null);
        }}
        title={t("admin:companies.rejectConfirmTitle")}
        message={t("admin:companies.rejectConfirm")}
        confirmLabel={t("admin:companies.rejectAction")}
        variant="destructive"
        isPending={isRejecting}
        onConfirm={async () => {
          if (!rejecting) return;
          setIsRejecting(true);
          const done = await pending.reject(rejecting);
          setIsRejecting(false);
          if (done) setRejecting(null);
        }}
      />
    </section>
  );
}
