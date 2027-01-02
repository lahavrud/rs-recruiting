import type { ReactNode } from "react";

import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import EmptyState from "@/components/ui/EmptyState";
import { buttonClass } from "@/components/ui/interaction";
import SeoHead from "@/components/ui/SeoHead";
import { SUPPORT_EMAIL, supportMailto } from "@/constants/contact";
import { handOverOnPlainClick } from "@/utils/authPrefill";

interface AlreadyAppliedProps {
  jobId: number;
  jobTitle: string;
  /** Known to a signed-in candidate, and in the 409 for an application that is still new. */
  applicationId: number | null;
  /** The application can still be edited (same flag as the job page's button). */
  isEditable: boolean;
  /** A signed-in candidate can open the application; a guest has no account to open it with. */
  isSignedIn: boolean;
  /** The address on the application, when the form had it: the account to open, and what support matches the file to. */
  email?: string;
}

/**
 * Shown instead of the apply wizard when this candidate already has a live
 * application for the job: the signed-in pre-check (`job.my_application`)
 * or the server's 409 on submit. A second application is refused, so the
 * screen says how to update the CV on the one already sent:
 *
 * - signed in, still new: edit it in the personal area (the existing page);
 * - a guest, still new: open an account with the same address (activation
 *   links the earlier application to it, and it is editable there), or mail
 *   the file to support;
 * - already in progress (locked), anyone: mail the file to support, and the
 *   admin replaces it from the job page.
 */
export default function AlreadyApplied({
  jobId,
  jobTitle,
  applicationId,
  isEditable,
  isSignedIn,
  email,
}: AlreadyAppliedProps) {
  const { t } = useTranslation("publicJobs");
  const canEditHere = isSignedIn && isEditable && applicationId !== null;
  const mailto = supportMailto(
    t("publicJobs:alreadyApplied.mail.subject", { title: jobTitle }),
    email ? t("publicJobs:alreadyApplied.mail.body", { email }) : "",
  );
  const supportLink = (
    <a href={mailto} dir="ltr" className="whitespace-nowrap text-white/80 underline underline-offset-4 transition hover:text-copper">
      {SUPPORT_EMAIL}
    </a>
  );

  let description: ReactNode;
  let primary: ReactNode;
  let secondary: ReactNode = null;
  if (canEditHere) {
    description = t("publicJobs:alreadyApplied.editableDescription");
    primary = (
      <Link to={`/candidate/applications/${applicationId}`} className={buttonClass({ variant: "primary", size: "md" })}>
        {t("publicJobs:detail.editYourApplication")}
      </Link>
    );
  } else if (isEditable && !isSignedIn) {
    description = t("publicJobs:alreadyApplied.guestDescription");
    // The address goes to the registration form in memory (utils/authPrefill),
    // never in the URL: a query string reaches GA4's page_location and logs.
    primary = (
      <Link
        to="/register-candidate"
        onClick={email ? handOverOnPlainClick(email) : undefined}
        className={buttonClass({ variant: "primary", size: "md" })}
      >
        {t("publicJobs:alreadyApplied.openAccount")}
      </Link>
    );
    secondary = (
      <p className="text-sm text-white/55">
        {t("publicJobs:alreadyApplied.orMail")} {supportLink}
      </p>
    );
  } else {
    // The address on one line, left to right: wrapped at its hyphen, RTL text broke it into two reversed halves.
    description = (
      <Trans
        i18nKey="publicJobs:alreadyApplied.lockedDescription"
        values={{ email: SUPPORT_EMAIL }}
        components={{ email: <bdi dir="ltr" className="whitespace-nowrap" /> }}
      />
    );
    primary = (
      <a href={mailto} className={buttonClass({ variant: "primary", size: "md" })}>
        {t("publicJobs:alreadyApplied.mailCv")}
      </a>
    );
    if (isSignedIn && applicationId !== null) {
      secondary = (
        <Link
          to={`/candidate/applications/${applicationId}`}
          className="text-sm text-white/55 underline-offset-4 transition hover:text-copper hover:underline"
        >
          {t("publicJobs:alreadyApplied.viewApplication")}
        </Link>
      );
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-6 pt-24 pb-16">
      <SeoHead title={t("publicJobs:alreadyApplied.title")} description={t("publicJobs:alreadyApplied.title")} noIndex />
      <EmptyState
        isPageTitle
        headline={t("publicJobs:alreadyApplied.title")}
        description={description}
        action={
          <div className="flex flex-col items-center gap-4">
            {primary}
            {secondary}
            <Link to={`/jobs/${jobId}`} className="text-sm text-white/50 transition hover:text-copper">
              {t("publicJobs:application.backToJob")}
            </Link>
          </div>
        }
      />
    </div>
  );
}
