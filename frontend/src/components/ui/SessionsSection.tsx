import { useRef, useState } from "react";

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

export default function SessionsSection({ headingLevel }: { headingLevel?: 2 | 3 } = {}) {
  const { t } = useTranslation("ui");
  const { logout } = useAuth();
  const [refreshTick, setRefreshTick] = useState(0);
  const [pending, setPending] = useState<
    { kind: "others" } | { kind: "one"; session: SessionRead } | null
  >(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: sessions, loading, error } = useFetch(listSessions, [refreshTick]);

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

  return (
    <SettingsCard
      headingLevel={headingLevel}
      icon={
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="size-4"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"
          />
        </svg>
      }
      title={t("ui:sessions.title")}
    >
      <p className="mb-3 text-xs text-white/55">
        {t("ui:sessions.description")}
      </p>

      {loading && (
        <p role="status" className="text-xs text-white/50">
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
        <p className="text-xs text-white/50">{t("ui:sessions.empty")}</p>
      )}

      {!loading && error == null && list.length > 0 && (
        <ul className="mb-3 divide-y divide-white/6">
          {list.map((s) => (
            <li
              key={s.id}
              className="flex items-center justify-between gap-2 py-2"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-medium text-white/70">
                    {parseDevice(s.user_agent, unknownDevice)}
                  </p>
                  {s.is_current && (
                    <span className="shrink-0 rounded-full bg-copper/15 px-1.5 py-px text-(length:--fs-tag) font-medium text-copper-light">
                      {t("ui:sessions.currentDevice")}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-(length:--fs-label) text-white/50">
                  {formatTimeAgo(s.created_at)}
                </p>
              </div>
              <Button
                variant="ghost-danger"
                size="xs"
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

      <div className="mt-auto flex items-center justify-between gap-3">
        <div className="text-(length:--fs-label)">
          {actionError && (
            <p role="alert" className="text-danger">
              {actionError}
            </p>
          )}
        </div>
        {hasOthers && (
          <Button
            variant="ghost-danger"
            size="sm"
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
        variant="danger"
        onConfirm={handleConfirm}
        isPending={busy}
      />
    </SettingsCard>
  );
}
