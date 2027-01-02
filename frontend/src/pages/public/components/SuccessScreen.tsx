import { Trans, useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { SUPPORT_EMAIL, supportMailto } from "@/constants/contact";
import type { JobPublicRead } from "@/types/jobs";

interface SuccessScreenProps {
  job: JobPublicRead | null;
  isClaimingAccount: boolean;
  /** A signed-in candidate updates the CV in the personal area; anyone else mails it. */
  isSignedIn: boolean;
  /** The address on the application, so support can match a mailed CV to it. */
  email: string;
}

const inlineLinkCls = "text-white/80 underline underline-offset-4 transition hover:text-copper";

export default function SuccessScreen({ job, isClaimingAccount, isSignedIn, email }: SuccessScreenProps) {
  const { t } = useTranslation("publicJobs");
  const mailto = supportMailto(
    t("publicJobs:alreadyApplied.mail.subject", { title: job?.title ?? "" }),
    email ? t("publicJobs:alreadyApplied.mail.body", { email }) : "",
  );

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-8">
      <div className="w-full max-w-2xl">
        <div className="rounded-xl border border-success/20 bg-success/8 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-success/30 bg-success/10 text-lg text-success">
            ✓
          </div>
          <h2 className="mt-5 text-lg font-semibold text-white/90">
            {t("publicJobs:application.submitted")}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-white/50">
            {t("publicJobs:application.submittedMessage")}{" "}
            <span className="text-white/70">{job?.title}</span>.{" "}
            {t("publicJobs:application.submittedDetail")}
          </p>
          {/* People came back to send the same job a better CV and were refused: say it's saved, and how to update it. */}
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            {isSignedIn ? (
              // The tag isn't <link>: an HTML void element, so Trans would leave the link empty.
              <Trans
                i18nKey="publicJobs:application.noNeedToResend.signedIn"
                components={{ applications: <Link to="/candidate/applications" className={inlineLinkCls} /> }}
              />
            ) : (
              <Trans
                i18nKey="publicJobs:application.noNeedToResend.guest"
                values={{ email: SUPPORT_EMAIL }}
                components={{
                  email: <a href={mailto} dir="ltr" className={`whitespace-nowrap ${inlineLinkCls}`} />,
                }}
              />
            )}
          </p>
          {isClaimingAccount && (
            <p className="mt-4 rounded-lg border border-copper/20 bg-copper/5 px-4 py-3 text-sm leading-relaxed text-white/65">
              {t("publicJobs:application.claim.accountCreated")}
            </p>
          )}
          <Link
            to="/jobs"
            className="mt-7 inline-block rounded-sm border border-white/20 px-6 py-2.5 text-sm text-white/60 transition hover:border-white/40 hover:text-white/90"
          >
            {t("publicJobs:application.browseMore")}
          </Link>
        </div>
      </div>
    </div>
  );
}
