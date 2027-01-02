import { useEffect, useId, useRef, useState } from "react";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import DisclosureChevron from "@/components/ui/DisclosureChevron";
import EmailFrame from "@/components/ui/EmailFrame";
import Icon from "@/components/ui/Icon";
import Skeleton from "@/components/ui/Skeleton";
import { cx } from "@/design/cx";
import { interactive } from "@/design/interactive";
import { FADE, SETTLE } from "@/design/motion";
import type { ApplicationWithDetails } from "@/types/candidates";
import { formatDate } from "@/utils/formatDate";

import { useDeclineEmailPreview, type DeclinePreviewState } from "../useDeclineEmailPreview";

/** The email's height under reduced motion: set, so nothing grows or jumps once it loads. */
const REDUCED_FRAME_HEIGHT_PX = 420;

type Choice = "send" | "skip";

interface Props {
  app: ApplicationWithDetails;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  /** `notify` false declines without the email. */
  onConfirm: (notify: boolean) => void;
}

/**
 * The decline step: send the decline email or not, in one dialog, with the email itself a click
 * away. A candidate who already got a decline for this job (and was reopened) is said so, and the
 * step defaults to no email; otherwise it defaults to sending. An address SES suppressed, or a
 * candidate who turned the status emails off (#1287), gets no email at all, so sending isn't
 * offered and the hint says why. The reason for a decline stays internal: nothing here changes
 * what the candidate reads.
 */
export default function DeclineDialog({ app, open, onOpenChange, pending, onConfirm }: Props) {
  const { t } = useTranslation("admin");
  // The server would drop the email anyway (the outbox row ends SUPPRESSED): never offer it.
  const suppressed = app.candidate_email_suppressed;
  // The candidate stopped the status emails: the server forces "no email" too.
  const optedOut = Boolean(app.candidate.status_emails_off_at);
  const noEmail = suppressed || optedOut;
  const { state, retry } = useDeclineEmailPreview(app.id, open && !noEmail);
  const fresh = state.kind === "ready" ? state.preview.decline_emailed_at : undefined;
  const emailedAt = fresh === undefined ? (app.decline_emailed_at ?? null) : fresh;
  // Null until the admin picks: the default follows what the server says, even if it answers late.
  const [picked, setPicked] = useState<Choice | null>(null);
  const choice: Choice = noEmail ? "skip" : (picked ?? (emailedAt ? "skip" : "send"));
  const name = "decline-email";
  const legendId = useId();
  const fieldset = useRef<HTMLFieldSetElement>(null);

  // Open on the choice that is checked, not on the first option (the dialog's own open focus
  // takes the first field, which in the reopened case is the unchecked "send").
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      fieldset.current?.querySelector<HTMLInputElement>("input:checked")?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  function change(next: boolean) {
    if (!next) setPicked(null);
    onOpenChange(next);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={change}
      title={t("admin:jobPage.decline.title")}
      description={t("admin:jobPage.decline.message", { name: app.candidate.full_name })}
      size="md"
      stickyFooter
      footer={
        <>
          <Button type="button" variant="dismiss" onClick={() => change(false)} disabled={pending}>
            {t("admin:jobPage.decline.cancel")}
          </Button>
          <Button type="button" variant="destructive" pending={pending} onClick={() => onConfirm(choice === "send")}>
            {t(choice === "send" ? "admin:jobPage.decline.confirm" : "admin:jobPage.decline.confirmSilent")}
          </Button>
        </>
      }
    >
      {emailedAt && (
        <p className="mb-3 flex items-start gap-2 text-small text-fg">
          <Icon name="info" size="sm" className="mt-0.5 shrink-0 text-fg-muted" />
          <span>
            {t("admin:jobPage.decline.alreadyEmailed")}{" "}
            <span className="whitespace-nowrap text-fg-muted">({formatDate(emailedAt)})</span>
          </span>
        </p>
      )}
      <fieldset ref={fieldset} aria-labelledby={legendId} className="grid gap-2">
        <legend id={legendId} className="sr-only">
          {t("admin:jobPage.decline.emailLegend")}
        </legend>
        <Option
          name={name}
          checked={choice === "send"}
          onPick={() => setPicked("send")}
          disabled={noEmail}
          label={t("admin:jobPage.decline.send")}
          hint={
            suppressed
              ? t("admin:jobPage.contact.emailSuppressed")
              : optedOut
                ? t("admin:jobPage.decline.optedOut")
                : t("admin:jobPage.decline.sendHint", { email: app.candidate.email })
          }
        />
        <Option
          name={name}
          checked={choice === "skip"}
          onPick={() => setPicked("skip")}
          label={t("admin:jobPage.decline.skip")}
          hint={t("admin:jobPage.decline.skipHint")}
        />
      </fieldset>
      {/* Kept in place while "no email" is chosen, so the dialog doesn't change height. */}
      {!noEmail && <Preview state={state} onRetry={retry} hidden={choice !== "send"} />}
    </Dialog>
  );
}

function Option({
  name,
  checked,
  onPick,
  label,
  hint,
  disabled = false,
}: {
  name: string;
  checked: boolean;
  onPick: () => void;
  label: string;
  hint: string;
  disabled?: boolean;
}) {
  return (
    <label
      className={cx(
        "flex items-start gap-3 rounded-control border px-3 py-2.5",
        disabled ? "cursor-not-allowed" : interactive.row,
        checked ? "border-line-strong bg-wash-subtle" : "border-line",
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onPick}
        className="mt-1 size-4 shrink-0 accent-(--color-action) disabled:cursor-not-allowed"
      />
      <span className="grid gap-0.5">
        <span className={cx("text-body", disabled ? "text-fg-muted" : "text-fg")}>{label}</span>
        <span className="text-small text-fg-muted">{hint}</span>
      </span>
    </label>
  );
}

/**
 * The email behind a disclosure. While "no email" is chosen it is `hidden`: the row keeps its
 * height (invisible, out of the tab order) and the email folds away, to come back as it was.
 */
function Preview({ state, onRetry, hidden }: { state: DeclinePreviewState; onRetry: () => void; hidden: boolean }) {
  const { t } = useTranslation("admin");
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const shown = open && !hidden;
  const regionId = useId();

  if (hidden) {
    return <div aria-hidden="true" className="mt-3 h-control-sm" />;
  }

  if (state.kind === "failed") {
    return (
      <p className="mt-3 flex flex-wrap items-center gap-x-3 text-small text-fg-muted">
        <span>{t("admin:jobPage.decline.previewFailed")}</span>
        <Button type="button" variant="link" size="control-sm" onClick={onRetry}>
          {t("admin:jobPage.errors.retry")}
        </Button>
      </p>
    );
  }
  if (state.kind === "loading") {
    return (
      <div role="status" aria-label={t("admin:jobPage.decline.previewLoading")} className="mt-3">
        <Skeleton className="h-control-sm w-full" />
      </div>
    );
  }
  const { preview } = state;
  return (
    <div className="mt-3">
      <button
        type="button"
        aria-expanded={shown}
        aria-controls={regionId}
        onClick={() => setOpen((o) => !o)}
        className={cx(
          "flex h-control-sm w-full items-center gap-2 rounded-control px-2 text-start text-small",
          interactive.item,
          "text-fg-muted",
        )}
      >
        <Icon name="mail" size="sm" className="shrink-0" />
        <span className="min-w-0 grow truncate">
          {t("admin:jobPage.decline.subject")} <span className="text-fg">{preview.subject}</span>
        </span>
        <span className="shrink-0">{t(shown ? "admin:jobPage.decline.hide" : "admin:jobPage.decline.show")}</span>
        <DisclosureChevron open={shown} />
      </button>
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div
            key="email"
            id={regionId}
            initial={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={reduced ? FADE : SETTLE}
            className="overflow-hidden"
          >
            <EmailFrame
              html={preview.html_body}
              title={t("admin:jobPage.decline.previewTitle")}
              className="mt-2"
              fixedHeight={reduced ? REDUCED_FRAME_HEIGHT_PX : undefined}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
