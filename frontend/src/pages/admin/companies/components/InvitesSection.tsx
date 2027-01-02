import { useRef, useState } from "react";

import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";

import RowMenu from "@/components/admin/patterns/RowMenu";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DisclosureChevron from "@/components/ui/DisclosureChevron";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/DropdownMenu";
import ErrorState from "@/components/ui/ErrorState";
import Skeleton from "@/components/ui/Skeleton";
import { interactive } from "@/design/interactive";
import { useMotion } from "@/design/motion";
import { InviteTokenStatus } from "@/types/enums";
import type { InviteTokenRead } from "@/types/invites";
import { formatDateLong } from "@/utils/formatDate";

import {
  inviteDatesKey,
  inviteExpiryLabel,
  matchesInvite,
  withoutReplacedInvites,
} from "../companiesUtils";

type Invites = Omit<ReturnType<typeof useInvites>, "loadMoreAt">;

import type { useInvites } from "../useInvites";

/** A status's text colour: only a live (pending) invite is coloured; the rest are history. */
function statusCls(status: string): string {
  return status === InviteTokenStatus.PENDING ? "text-fg" : "text-fg-muted";
}

/** One invite: whom, its status, when it was sent and until when the link works, and its actions. */
function InviteRow({
  invite,
  invites,
  onRevoke,
  onDelete,
}: {
  invite: InviteTokenRead;
  invites: Invites;
  onRevoke: (i: InviteTokenRead) => void;
  onDelete: (i: InviteTokenRead) => void;
}) {
  const { t } = useTranslation("admin");
  const isPending = invite.status === InviteTokenStatus.PENDING;
  const canResend = invite.status !== InviteTokenStatus.USED;
  // The invited company and its contact, each its own direction (a Latin name keeps its period at its end).
  const who = [
    invite.company_name,
    [invite.contact_first_name, invite.contact_last_name].filter(Boolean).join(" "),
  ].filter(Boolean);
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-line py-3 wide:grid-cols-[minmax(0,1fr)_7rem_auto_auto]">
      <div className="min-w-0">
        <p className="truncate text-body text-fg">
          <bdi dir="ltr">{invite.email}</bdi>
        </p>
        {who.length > 0 && (
          <p className="truncate text-small text-fg-muted">
            {who.map((part, i) => (
              <span key={i}>
                {i > 0 && " · "}
                <span dir="auto">{part}</span>
              </span>
            ))}
          </p>
        )}
      </div>
      <p
        className={`col-start-1 row-start-2 text-small wide:col-start-auto wide:row-start-auto ${statusCls(invite.status)}`}
      >
        {t(`admin:companies.inviteStatusLabels.${invite.status}`)}
      </p>
      <p className="col-start-1 text-meta text-fg-muted wide:col-start-auto wide:whitespace-nowrap">
        {t(inviteDatesKey(invite), {
          sent: formatDateLong(invite.created_at),
          expires: inviteExpiryLabel(invite.expires_at),
        })}
      </p>
      <div className="col-start-2 row-span-3 row-start-1 wide:col-start-auto wide:row-span-1 wide:row-start-auto">
        <RowMenu label={t("common:moreFor", { name: invite.email })}>
          {canResend && (
            <DropdownMenuItem
              onSelect={() => void invites.resend(invite)}
              disabled={invites.resendingId !== null}
            >
              {t(
                isPending
                  ? "admin:companies.resendAction"
                  : "admin:companies.reactivateAction",
              )}
            </DropdownMenuItem>
          )}
          {isPending && (
            <DropdownMenuItem variant="danger" onSelect={() => onRevoke(invite)}>
              {t("admin:companies.revokeAction")}
            </DropdownMenuItem>
          )}
          {canResend && <DropdownMenuSeparator />}
          <DropdownMenuItem variant="danger" onSelect={() => onDelete(invite)}>
            {t("admin:companies.deleteInviteAction")}
          </DropdownMenuItem>
        </RowMenu>
      </div>
    </li>
  );
}

/**
 * "הזמנות שנשלחו", collapsed at the bottom of the list: the invites are history more than work.
 * Opening it loads them; an invite sent from the page header opens it.
 */
export default function InvitesSection({
  open,
  onOpenChange,
  count,
  invites,
  loadMoreAt,
  query,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Invites still pending (the overview's count); null while it loads. */
  count: number | null;
  invites: Invites;
  /** The list's load-more sentinel. */
  loadMoreAt: (node: HTMLElement | null) => void;
  query: string;
}) {
  const { t } = useTranslation("admin");
  const { t: motionT, reduced } = useMotion();
  const [confirm, setConfirm] = useState<{
    kind: "revoke" | "delete";
    invite: InviteTokenRead;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const shown = withoutReplacedInvites(invites.invites).filter((i) =>
    matchesInvite(i, query),
  );
  // The page's search reaches the invites too: a query they match opens the section (until the
  // admin folds it for that query), and the header counts the matches instead of the pending.
  const searching = query.trim() !== "";
  const [foldedFor, setFoldedFor] = useState<string | null>(null);
  const isOpen = open || (searching && shown.length > 0 && foldedFor !== query);
  function toggle() {
    if (isOpen) {
      onOpenChange(false);
      setFoldedFor(searching ? query : null);
    } else {
      onOpenChange(true);
      setFoldedFor(null);
    }
  }

  let body;
  if (invites.isLoading) {
    body = (
      <div role="status" className="space-y-3 py-3">
        <span className="sr-only">{t("admin:companiesList.loading")}</span>
        <Skeleton className="h-5 w-64" />
        <Skeleton className="h-5 w-56" />
      </div>
    );
  } else if (invites.error) {
    body = (
      <ErrorState
        variant="plain"
        message={t("admin:companies.inviteList.loadError")}
        onRetry={invites.reload}
      />
    );
  } else if (invites.invites.length === 0) {
    body = (
      <p className="py-3 text-small text-fg-muted">
        {t("admin:companies.inviteList.empty")}
      </p>
    );
  } else if (shown.length === 0) {
    body = (
      <p className="py-3 text-small text-fg-muted">
        {t("admin:companiesList.noMatch")}
      </p>
    );
  } else {
    body = (
      <ul className="border-t border-line">
        {shown.map((invite) => (
          <InviteRow
            key={invite.id}
            invite={invite}
            invites={invites}
            onRevoke={(i) => setConfirm({ kind: "revoke", invite: i })}
            onDelete={(i) => setConfirm({ kind: "delete", invite: i })}
          />
        ))}
        <li ref={loadMoreAt} aria-hidden="true" />
      </ul>
    );
  }

  return (
    <section aria-labelledby="sent-invites" className="mt-12">
      <h2 id="sent-invites">
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls="sent-invites-body"
          onClick={toggle}
          className={`${interactive.item} -mx-2 flex min-h-10 items-center gap-2.5 rounded-control px-2 text-body font-medium text-fg-muted`}
        >
          {t("admin:companiesList.invitesTitle")}
          {searching
            ? shown.length > 0 && (
                <span className="text-small tabular-nums">
                  {t("admin:companiesList.invitesMatching", { count: shown.length })}
                </span>
              )
            : count != null &&
              count > 0 && (
                <span className="text-small tabular-nums">
                  {t("admin:companiesList.invitesPending", { count })}
                </span>
              )}
          <DisclosureChevron open={isOpen} />
        </button>
      </h2>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id="sent-invites-body"
            key="body"
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={reduced ? { opacity: 1 } : { height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={motionT("open")}
            // The section sits at the page's end: once opened, bring its rows into view (not when a
            // search opened it: the admin is still typing at the top).
            onAnimationComplete={(def) => {
              if (
                !open ||
                def === "exit" ||
                typeof def !== "object" ||
                !("opacity" in def) ||
                def.opacity !== 1
              )
                return;
              bodyRef.current?.scrollIntoView({
                block: "nearest",
                behavior: reduced ? "auto" : "smooth",
              });
            }}
            ref={bodyRef}
            className="overflow-hidden"
          >
            <div className="pt-2">{body}</div>
          </motion.div>
        )}
      </AnimatePresence>

      <ConfirmDialog
        open={confirm != null}
        onOpenChange={(o) => {
          if (!o && !isBusy) setConfirm(null);
        }}
        title={t(
          confirm?.kind === "revoke"
            ? "admin:companies.revokeConfirmTitle"
            : "admin:companies.deleteInviteConfirmTitle",
        )}
        message={t(
          confirm?.kind === "revoke"
            ? "admin:companies.inviteList.revokeConfirm"
            : "admin:companies.inviteList.deleteConfirm",
        )}
        confirmLabel={t(
          confirm?.kind === "revoke"
            ? "admin:companies.revokeAction"
            : "admin:companies.deleteInviteAction",
        )}
        variant="destructive"
        isPending={isBusy}
        onConfirm={async () => {
          if (!confirm) return;
          setIsBusy(true);
          const done = await (confirm.kind === "revoke"
            ? invites.revoke(confirm.invite)
            : invites.remove(confirm.invite));
          setIsBusy(false);
          if (done) setConfirm(null);
        }}
      />
    </section>
  );
}
