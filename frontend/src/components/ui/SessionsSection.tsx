import { useId, useRef, useState, type ReactNode } from "react";

import { useTranslation } from "react-i18next";

import { useAuth } from "@/hooks/useAuth";
import { useFetch } from "@/hooks/useFetch";
import {
  listSessions,
  revokeOtherSessions,
  revokeSession,
  type SessionRead,
} from "@/services/auth";
import { apiErrorKey } from "@/utils/apiError";
import { formatTimeAgo } from "@/utils/formatDate";

import Button from "./Button";
import ConfirmDialog from "./ConfirmDialog";
import ErrorState from "./ErrorState";
import Icon from "./Icon";
import SettingsCard from "./SettingsCard";

function parseDevice(ua: string | null, fallback: string): string {
  if (!ua) return fallback;

  const os =
    /iPhone|iPad/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Windows NT/.test(ua)
          ? "Windows"
          : /Macintosh/.test(ua)
            ? "macOS"
            : /Linux/.test(ua)
              ? "Linux"
              : null;

  const browser =
    /Edg\//.test(ua)
      ? "Edge"
      : /OPR\//.test(ua)
        ? "Opera"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Firefox\//.test(ua)
            ? "Firefox"
            : /Safari\//.test(ua)
              ? "Safari"
              : null;

  if (browser && os) return `${browser} / ${os}`;
  if (browser) return browser;
  if (os) return os;
  return fallback;
}

/** The group look of the admin settings: a small title over the content, no card around it. */
function GroupFrame({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section id={id} tabIndex={id ? -1 : undefined} aria-labelledby={headingId} className="scroll-mt-6 focus:outline-none">
      <h2 id={headingId} className="text-(length:--text-body) font-medium text-fg">
        {title}
      </h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

interface SessionsSectionProps {
  /** `card` (the default) is a bordered panel with an icon; `group` is the admin settings' titled group. */
  variant?: "card" | "group";
  /** The anchor a settings index links to. */
  id?: string;
  headingLevel?: 2 | 3;
  /** Bump to read the list again: the page changed the sessions itself (a password change ends the others). */
  reloadKey?: number;
}

export default function SessionsSection({ id, headingLevel, reloadKey = 0, variant = "card" }: SessionsSectionProps = {}) {
  const { t } = useTranslation("ui");
  const { logout } = useAuth();
  const [refreshTick, setRefreshTick] = useState(0);
  const [pending, setPending] = useState<
    { kind: "others" } | { kind: "one"; session: SessionRead } | null
  >(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: sessions, loading, error } = useFetch(listSessions, [refreshTick, reloadKey]);
  // After a revoke the button that opened the dialog (or the row) is gone: focus goes to the
  // section's first line instead of falling to <body>.
  const top = useRef<HTMLParagraphElement>(null);

  async function handleConfirm() {
    if (!pending || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    try {
      if (pending.kind === "others") {
        await revokeOtherSessions();
        setRefreshTick((n) => n + 1);
      } else {
        await revokeSession(pending.session.id);
        if (pending.session.is_current) {
          logout();
        } else {
          setRefreshTick((n) => n + 1);
        }
      }
      setPending(null);
    } catch (err) {
      setPending(null);
      setActionError(t(apiErrorKey(err, { 409: "ui:sessions.errors.currentUnknown" })));
      // The row may already be gone (revoked elsewhere): show the real list.
      setRefreshTick((n) => n + 1);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const list: SessionRead[] = sessions ?? [];
  const hasOthers = list.some((s) => !s.is_current);
  const copyKey =
    pending?.kind === "one"
      ? pending.session.is_current
        ? "confirmCurrent"
        : "confirmOne"
      : "confirmOthers";
  const unknownDevice = t("ui:sessions.unknownDevice");

  const isGroup = variant === "group";
  const body = (
    <>
      <p ref={top} tabIndex={-1} className="mb-3 text-(length:--text-small) text-fg-muted focus:outline-none">
        {t("ui:sessions.description")}
      </p>

      {loading && (
        <p role="status" aria-busy="true" className="text-(length:--text-small) text-fg-muted">
          {t("ui:sessions.loading")}
        </p>
      )}

      {!loading && error != null && (
        <ErrorState
          message={t("ui:sessions.loadError")}
          onRetry={() => setRefreshTick((n) => n + 1)}
        />
      )}

      {!loading && error == null && list.length === 0 && (
        <p className="text-(length:--text-small) text-fg-muted">{t("ui:sessions.empty")}</p>
      )}

      {!loading && error == null && list.length > 0 && (
        <ul className={isGroup ? "divide-y divide-line border-y border-line" : "mb-3 divide-y divide-line"}>
          {list.map((s) => (
            <li
              key={s.id}
              className={`flex items-center justify-between gap-2 ${isGroup ? "py-4" : "py-2"}`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-(length:--text-small) font-medium text-fg">
                    {parseDevice(s.user_agent, unknownDevice)}
                  </p>
                  {s.is_current && (
                    <span className="shrink-0 text-(length:--fs-label) font-medium text-fg">
                      {t("ui:sessions.currentDevice")}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-(length:--fs-label) text-fg-muted">
                  {formatTimeAgo(s.created_at)}
                </p>
              </div>
              <Button
                variant="quiet"
                size="control-sm"
                className="shrink-0"
                disabled={busy}
                aria-label={t("ui:sessions.revokeLabel", {
                  device: parseDevice(s.user_agent, unknownDevice),
                })}
                onClick={() => setPending({ kind: "one", session: s })}
              >
                {t("ui:sessions.revoke")}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className={`${isGroup ? "mt-4" : "mt-auto"} flex items-center justify-between gap-3`}>
        <div className="text-(length:--fs-label)">
          {actionError && (
            <p role="alert" className="text-destructive">
              {actionError}
            </p>
          )}
        </div>
        {hasOthers && (
          // Secondary, not destructive: it loses no data and the dialog confirms it (the dialog's
          // button stays destructive). Red here read like account deletion, and failed AA on the site.
          <Button
            variant="secondary"
            size="control-sm"
            disabled={busy}
            onClick={() => setPending({ kind: "others" })}
          >
            {t("ui:sessions.logoutOthers")}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !busy) setPending(null);
        }}
        title={t(`ui:sessions.${copyKey}.title`)}
        message={t(`ui:sessions.${copyKey}.message`)}
        confirmLabel={
          pending?.kind === "others"
            ? t("ui:sessions.logoutOthers")
            : t("ui:sessions.revoke")
        }
        variant="destructive"
        onConfirm={handleConfirm}
        isPending={busy}
        restoreFocusTo={() => top.current}
      />
    </>
  );
  if (variant === "group") {
    return (
      <GroupFrame id={id} title={t("ui:sessions.title")}>
        {body}
      </GroupFrame>
    );
  }
  return (
    <SettingsCard id={id} headingLevel={headingLevel} icon={<Icon name="desktop" size="sm" />} title={t("ui:sessions.title")}>
      {body}
    </SettingsCard>
  );
}
