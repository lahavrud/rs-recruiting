import { type MouseEvent, useEffect, useRef } from "react";

import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/interaction";
import SeoHead from "@/components/ui/SeoHead";
import { setAuthPrefillEmail } from "@/utils/authPrefill";

import { applyReturnPath } from "./applicationUtils";

interface AccountExistsProps {
  jobId: number;
  /** The address the guest typed, which belongs to an active candidate account. */
  email: string;
  /** Back to the wizard (its state is kept), to apply with another address. */
  onUseAnotherEmail: () => void;
}

const secondaryCls =
  "text-sm text-white/55 underline-offset-4 transition hover:text-copper hover:underline";

/**
 * Shown instead of the apply wizard when the server refuses a guest's
 * application because the address already has a candidate account
 * (409 `email_already_registered`). It used to be a red line under the email
 * field on step 1, with no way in: the application was lost. Now the one next
 * step is signing in, and the login sends them back to this job's form, which
 * a signed-in candidate gets prefilled from the profile (CV included).
 */
export default function AccountExists({
  jobId,
  email,
  onUseAnotherEmail,
}: AccountExistsProps) {
  const { t } = useTranslation("publicJobs");
  const loginTo = `/login?redirect=${encodeURIComponent(applyReturnPath(jobId))}`;
  // The address goes to the sign-in forms in memory (utils/authPrefill), never
  // in the URL or router state: those reach logs, analytics and the dataLayer.
  // Only for a plain click, which navigates this tab: a modified one opens
  // another tab that can't see this memory, and would leave the address behind
  // for a later, unrelated visit to the sign-in form here.
  const handOverEmail = (event: MouseEvent<HTMLAnchorElement>) => {
    const isModified = event.metaKey || event.altKey || event.ctrlKey || event.shiftKey;
    if (event.button === 0 && !isModified) setAuthPrefillEmail(email);
  };

  // The submit button the candidate pressed is gone: put focus on the new
  // page's heading, so a screen reader announces it instead of <body>.
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const heading = rootRef.current?.querySelector<HTMLElement>("[data-page-heading]");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }, []);

  return (
    <div ref={rootRef} className="mx-auto w-full max-w-2xl px-6 pt-24 pb-16">
      <SeoHead
        title={t("publicJobs:accountExists.title")}
        description={t("publicJobs:accountExists.title")}
        noIndex
      />
      <EmptyState
        isPageTitle
        headline={t("publicJobs:accountExists.title")}
        // The address reads left to right inside the Hebrew sentence (a long one may wrap).
        description={
          <Trans
            i18nKey="publicJobs:accountExists.description"
            values={{ email }}
            components={{
              email: <bdi dir="ltr" className="wrap-anywhere text-white/75" />,
            }}
          />
        }
        action={
          <div className="flex flex-col items-center gap-4">
            <Link
              to={loginTo}
              onClick={handOverEmail}
              className={buttonClass({ variant: "primary", size: "md" })}
            >
              {t("publicJobs:accountExists.login")}
            </Link>
            <Link
              to="/forgot-password"
              onClick={handOverEmail}
              className={secondaryCls}
            >
              {t("publicJobs:accountExists.forgotPassword")}
            </Link>
            <button type="button" onClick={onUseAnotherEmail} className={secondaryCls}>
              {t("publicJobs:accountExists.useAnotherEmail")}
            </button>
          </div>
        }
      />
    </div>
  );
}
