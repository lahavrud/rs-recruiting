import { useRef, useState } from "react";

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import PageTitle from "@/components/admin/patterns/PageTitle";
import { WORKSPACE_STAGES } from "@/components/admin/workspace/workspaceStages";
import { UP_STATE } from "@/components/layout/routeDirection";
import Button from "@/components/ui/Button";
import CompanyName from "@/components/ui/CompanyName";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { buttonClass } from "@/components/ui/interaction";
import { useToast } from "@/hooks/useToast";
import { ContactLinks } from "@/pages/admin/job/components/ContactIcons";
import type { AdminCompanyPage } from "@/types/companies";
import { formatDateLong } from "@/utils/formatDate";

import { awaitsAdmin, contactName } from "../companyPageUtils";

/** A company waiting on the admin wears the "new" stage's hue, as a job waiting for approval does. */
const WAITING_HUE = WORKSPACE_STAGES[0].hue;

interface Props {
  page: AdminCompanyPage;
  onApprove: () => Promise<void>;
  onReject: () => Promise<void>;
  /** After a reject: the registration is gone, so the page leaves for the list. */
  onRejected: () => void;
}

/** Back link, the company's name, its contact person with the job page's icons, and its account. */
export default function CompanyHeader({
  page,
  onApprove,
  onReject,
  onRejected,
}: Props) {
  const { t } = useTranslation("admin");
  const { profile } = page;
  const person = contactName(profile);
  const reach = person || profile.name;
  return (
    // The title type like every admin page's, in CompanyName's copper (5.0:1 on the page surface).
    <PageTitle
      dir="auto"
      title={<CompanyName name={profile.name} inheritWeight />}
      back={
        <Link
          to="/admin/companies"
          state={UP_STATE}
          className={`${buttonClass({ variant: "quiet", size: "nav" })} -mx-3`}
        >
          {t("admin:companyPage.back")}
        </Link>
      }
    >
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <p className="text-body text-fg">
          <span className="text-fg-muted">{t("admin:companyPage.contact.label")} </span>
          {person ? <span dir="auto">{person}</span> : (
            <span className="text-fg-muted">{t("admin:companyPage.contact.none")}</span>
          )}
        </p>
        <ContactLinks
          name={reach}
          groupLabel={t("admin:companyPage.contact.group", { name: reach })}
          audience="company"
          greet={person}
          phone={profile.contact_mobile_phone}
          email={profile.contact_email}
          edge="start"
          className="-mx-2 flex items-center gap-0.5"
        />
      </div>
      <AccountLine
        page={page}
        onApprove={onApprove}
        onReject={onReject}
        onRejected={onRejected}
      />
    </PageTitle>
  );
}

/** Where the account stands, a dot in the stage map's "new" hue while it waits on the admin, and the admin's actions then. */
function AccountLine({ page, onApprove, onReject, onRejected }: Props) {
  const { t } = useTranslation("admin");
  const toast = useToast();
  const [approving, setApproving] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const { account } = page;
  const waiting = awaitsAdmin(account);

  async function approve() {
    setApproving(true);
    try {
      await onApprove();
      // The buttons go with the new state: the status line, which says it, takes focus.
      statusRef.current?.focus({ preventScroll: true });
      toast.success(
        t(
          account === "link_expired"
            ? "admin:companyPage.account.resent"
            : "admin:companyPage.account.approved",
        ),
      );
    } catch {
      toast.error(t("admin:companies.approveError"));
    } finally {
      setApproving(false);
    }
  }

  async function reject() {
    setRejecting(true);
    try {
      await onReject();
      setRejectOpen(false);
      toast.success(t("admin:companyPage.account.rejected"));
      onRejected();
    } catch {
      toast.error(t("admin:companies.rejectError"));
    } finally {
      setRejecting(false);
    }
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <p
        ref={statusRef}
        tabIndex={-1}
        className={`inline-flex items-center gap-2 text-small outline-none ${waiting ? `font-medium ${WAITING_HUE.text}` : "text-fg-muted"}`}
      >
        {waiting && (
          <span
            aria-hidden="true"
            className={`size-1.5 shrink-0 rounded-full ${WAITING_HUE.bar}`}
          />
        )}
        {t(`admin:companyPage.account.${account}`)}
        {/* Only a company that has joined (active); the others show where they stand. */}
        {account === "active" && (
          <>
            <span className="mx-1" aria-hidden="true"> · </span>
            {t("admin:companyPage.account.joined", { date: formatDateLong(page.profile.created_at) })}
          </>
        )}
      </p>
      {waiting && (
        <div className="flex gap-2">
          <Button
            size="control-sm"
            pending={approving}
            disabled={rejecting}
            onClick={approve}
          >
            {t(
              account === "link_expired"
                ? "admin:companyPage.account.resend"
                : "admin:companyPage.account.approve",
            )}
          </Button>
          <Button
            size="control-sm"
            variant="secondary"
            disabled={approving}
            onClick={() => setRejectOpen(true)}
          >
            {t("admin:companyPage.account.reject")}
          </Button>
        </div>
      )}
      <ConfirmDialog
        open={rejectOpen}
        onOpenChange={(open) => !rejecting && setRejectOpen(open)}
        title={t("admin:companyPage.account.rejectTitle", { name: page.profile.name })}
        message={t("admin:companyPage.account.rejectMessage")}
        confirmLabel={t("admin:companyPage.account.rejectConfirm")}
        variant="destructive"
        isPending={rejecting}
        onConfirm={reject}
      />
    </div>
  );
}
