import { useEffect, useRef, useState } from "react";

import axios from "axios";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import Button from "@/components/ui/Button";
import Logo from "@/components/ui/Logo";
import SeoHead from "@/components/ui/SeoHead";
import { SUPPORT_EMAIL } from "@/constants/contact";
import { unsubscribeByToken } from "@/services/candidate";

import AuthShell from "./components/AuthShell";

/**
 * The unsubscribe link in the status-update emails (#1287).
 *
 * Opening the page changes nothing: mail scanners fetch every link in an
 * email, so only the button's POST unsubscribes. Public, no login: anonymous
 * applicants get these emails too. A mail client's one-click unsubscribe posts
 * to the same endpoint without ever showing this page.
 *
 * `noIndex` as a meta tag, not a robots.txt Disallow: the edge serves the route
 * 200 to crawlers, and a crawler has to be able to fetch the page to read it.
 */

type State = "confirming" | "submitting" | "success" | "error";

/** Only a 400 means the link is bad; a 429 or a network error leaves it usable. */
type ErrorKind = "invalid" | "tooMany" | "failed";

function errorKindFor(error: unknown): ErrorKind {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    if (status === 400) return "invalid";
    if (status === 429) return "tooMany";
  }
  return "failed";
}

const ERROR_TITLE: Record<ErrorKind, string> = {
  invalid: "candidate:unsubscribe.error.invalidTitle",
  tooMany: "candidate:unsubscribe.error.tooManyTitle",
  failed: "candidate:unsubscribe.error.failedTitle",
};

const ERROR_MESSAGE: Record<ErrorKind, string> = {
  invalid: "candidate:unsubscribe.error.invalid",
  tooMany: "candidate:unsubscribe.error.tooMany",
  failed: "candidate:unsubscribe.error.failed",
};

function titleKey(state: State, errorKind: ErrorKind): string {
  if (state === "success") return "candidate:unsubscribe.success.title";
  if (state === "error") return ERROR_TITLE[errorKind];
  return "candidate:unsubscribe.title";
}

export default function UnsubscribePage() {
  const { t } = useTranslation("candidate");
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token");
  const [state, setState] = useState<State>(() => (token ? "confirming" : "error"));
  const [errorKind, setErrorKind] = useState<ErrorKind>("invalid");
  const headingRef = useRef<HTMLHeadingElement>(null);
  // SeoHead also sets the tab title, which follows the page's heading.
  const head = <SeoHead title={t(titleKey(state, errorKind))} description="" noIndex />;

  // Pull focus to the outcome so the change isn't silent for screen readers.
  useEffect(() => {
    if (state === "success" || state === "error") headingRef.current?.focus();
  }, [state]);

  async function handleConfirm() {
    if (!token) return;
    setState("submitting");
    try {
      await unsubscribeByToken(token);
      setState("success");
    } catch (err) {
      setErrorKind(errorKindFor(err));
      setState("error");
    }
  }

  if (state === "success") {
    return (
      <AuthShell>
        {head}
        <div
          className="w-full max-w-md rounded-xl border border-success/20 bg-success/8 p-10 text-center"
          role="status"
          aria-live="polite"
        >
          <div className="flex justify-center">
            <Logo size={32} isDecorative />
          </div>
          <div
            className="mx-auto mt-6 flex h-12 w-12 items-center justify-center rounded-full border border-success/30 bg-success/10 text-lg text-success"
            aria-hidden="true"
          >
            ✓
          </div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="mt-5 text-lg font-semibold text-white/90 outline-none"
          >
            {t("candidate:unsubscribe.success.title")}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/60">
            {t("candidate:unsubscribe.success.message")}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            {t("candidate:unsubscribe.success.undo")}
          </p>
          {/* Its own line, unbroken: at phone width the address wrapped at its hyphen. */}
          <p className="mt-1 text-sm">
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="whitespace-nowrap text-copper underline-offset-2 hover:underline"
            >
              <bdi>{SUPPORT_EMAIL}</bdi>
            </a>
          </p>
        </div>
      </AuthShell>
    );
  }

  if (state === "error") {
    return (
      <AuthShell>
        {head}
        <div
          className="w-full max-w-md rounded-xl border border-danger/20 bg-danger/8 p-10 text-center"
          role="alert"
        >
          <div
            className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-danger/30 bg-danger/10 text-lg text-danger"
            aria-hidden="true"
          >
            ✕
          </div>
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="mt-5 text-lg font-semibold text-white/90 outline-none"
          >
            {t(ERROR_TITLE[errorKind])}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/60">
            {t(ERROR_MESSAGE[errorKind])}
          </p>
          {errorKind === "invalid" ? (
            <p className="mt-3 text-sm">
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="text-copper underline-offset-2 hover:underline"
              >
                <bdi>{SUPPORT_EMAIL}</bdi>
              </a>
            </p>
          ) : (
            <Button variant="secondary" size="lg" className="mt-7" onClick={handleConfirm}>
              {t("candidate:unsubscribe.error.retry")}
            </Button>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      {head}
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-card-raised p-10 text-center">
        <div className="flex justify-center">
          <Logo size={32} isDecorative />
        </div>
        <h1 className="mt-6 text-lg font-semibold text-white/90">
          {t("candidate:unsubscribe.title")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-white/60">
          {t("candidate:unsubscribe.message")}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-white/50">
          {t("candidate:unsubscribe.essential")}
        </p>
        <Button
          variant="primary"
          size="lg"
          className="mt-7 w-full"
          pending={state === "submitting"}
          onClick={handleConfirm}
        >
          {t("candidate:unsubscribe.confirm")}
        </Button>
      </div>
    </AuthShell>
  );
}
