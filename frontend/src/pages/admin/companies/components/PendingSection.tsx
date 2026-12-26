import { useState } from "react";

import { useTranslation } from "react-i18next";

import { stageByKey } from "@/components/admin/workspace/workspaceStages";
import Button from "@/components/ui/Button";
import CompanyName from "@/components/ui/CompanyName";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/DropdownMenu";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import type { CompanyProfileRead } from "@/types/auth";
import type { PendingCompanyRead } from "@/types/companies";
import { formatDateLong } from "@/utils/formatDate";

import CompanyDetailDialog from "../../components/CompanyDetailDialog";
import { matchesQuery } from "../companiesUtils";
import CompanyContact from "./CompanyContact";
import RowMenu from "./RowMenu";

import type { usePendingCompanyList } from "../usePendingCompanyList";

// Waiting for the admin's approval: the hue jobs waiting for approval wear (the "new" stage's).
const WAITING_HUE = stageByKey("new").hue;
const PENDING_COLS = "wide:grid-cols-[minmax(0,1fr)_8.5rem_auto] wide:gap-x-8";

/**
 * "ממתינות לאישור": companies that registered and wait for the admin, above the list. Shown
 * only while there are any. Approve sends the activation link; reject deletes the registration.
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
  const [detail, setDetail] = useState<CompanyProfileRead | null>(null);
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
  if (rows.length === 0) return null;

  const shown = rows.filter((row) => {
    const p = row.company_profile;
    return matchesQuery(query, [p.name, p.contact_first_name, p.contact_last_name, row.user.email], [p.contact_mobile_phone]);
  });

  return (
    <section aria-labelledby="pending-companies" className="mb-12">
      <h2 id="pending-companies" className="flex items-baseline gap-2.5 text-title font-bold text-fg">
        <span aria-hidden="true" className={`size-2 shrink-0 self-center rounded-full ${WAITING_HUE.bar}`} />
        {t("admin:companies.tabs.pending")}
        <span className={`text-body font-medium tabular-nums ${WAITING_HUE.text}`}>{rows.length}</span>
      </h2>
      {shown.length === 0 ? (
        <p className="mt-3 text-small text-fg-muted">{t("admin:companiesList.noMatch")}</p>
      ) : (
        <ul className="mt-3 border-t border-line">
          {shown.map((row) => {
            const p = row.company_profile;
            const person = `${p.contact_first_name} ${p.contact_last_name}`.trim();
            const sent = pending.isInvitationSent(row);
            const busy = pending.approvingId === row.user.id;
            return (
              <li key={row.user.id} className={`grid gap-y-3 border-b border-line py-4 wide:items-center ${PENDING_COLS}`}>
                <div className="min-w-0">
                  <CompanyName name={p.name} className="text-lead" />
                  <p className="mt-0.5 text-small text-fg-muted">
                    {person}
                    <span className="mx-2" aria-hidden="true">·</span>
                    {t("admin:companiesList.registered", { date: formatDateLong(row.user.created_at) })}
                    {sent && <span className="ms-3 text-meta text-fg-muted">{t("admin:companies.invitationSentBadge")}</span>}
                  </p>
                </div>
                <div className="flex wide:justify-end">
                  <CompanyContact companyName={p.name} person={person} mobile={p.contact_mobile_phone} email={p.contact_email || row.user.email} />
                </div>
                <div className="flex items-center gap-2 wide:justify-end">
                  <Button
                    variant={sent ? "secondary" : "primary"}
                    size="control-sm"
                    pending={busy}
                    disabled={pending.approvingId !== null && !busy}
                    onClick={() => void pending.approve(row)}
                    className="max-wide:flex-1"
                  >
                    {t(sent ? "admin:companies.resendApprovalAction" : "admin:companies.approveAction")}
                  </Button>
                  <RowMenu label={t("admin:companiesList.moreFor", { name: p.name })}>
                    <DropdownMenuItem onSelect={() => setDetail(p)}>{t("admin:companies.viewAction")}</DropdownMenuItem>
                    <DropdownMenuSeparator />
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
      )}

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
      <CompanyDetailDialog profile={detail} onClose={() => setDetail(null)} onEdit={() => undefined} isEditButtonHidden />
    </section>
  );
}
