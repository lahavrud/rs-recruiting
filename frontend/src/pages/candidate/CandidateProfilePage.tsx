import { useState } from "react";

import { useTranslation } from "react-i18next";

import PageHeader from "@/components/ui/PageHeader";
import SessionsSection from "@/components/ui/SessionsSection";
import { useFetch } from "@/hooks/useFetch";
import { usePageTitle } from "@/hooks/usePageTitle";
import { useResetOnTrigger } from "@/hooks/useResetOnTrigger";
import { getMe, type CandidateMeRead } from "@/services/candidate";
import { errorAlertClsLg } from "@/styles/forms";

import AccountDeletionSection from "./components/AccountDeletionSection";
import ApplyAutofillSection from "./components/ApplyAutofillSection";
import DataExportSection from "./components/DataExportSection";
import EmailPreferencesSection from "./components/EmailPreferencesSection";
import IdentitySection from "./components/IdentitySection";
import SecuritySection from "./components/SecuritySection";

/**
 * Candidate self-service profile (Sprint 11 / #608).
 *
 * Five sections, each owns its own submit-state so a failure on one
 * doesn't grey out the others:
 *  1. Identity         — name + email (email read-only). Only these two
 *                        are mandatory; everything below is optional
 *                        autofill metadata used by the apply form.
 *  2. Apply autofill   — phone + LinkedIn. Both nullable — clear to
 *                        remove. The apply form will prompt the
 *                        candidate inline if a live application is
 *                        missing phone.
 *  3. Resume           — current file + upload (replace) + remove
 *  4. Security         — change-password (current + new + confirm)
 *  5. Your data        — request GDPR export (emailed download link)
 *  6. Emails           — the status-update emails on or off (#1287)
 */
export default function CandidateProfilePage() {
  const { t } = useTranslation('candidate');
  usePageTitle(t("candidate:profile.eyebrow"));
  const [me, setMe] = useState<CandidateMeRead | null>(null);
  // Settings group is collapsed by default — it's account controls
  // (password, GDPR export), secondary to the profile content above.
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // A password change ends every other session: the sessions card reads itself again.
  const [sessionsKey, setSessionsKey] = useState(0);

  const { data: fetchedMe, loading, error: fetchError } = useFetch(getMe, []);
  useResetOnTrigger(fetchedMe, () => setMe(fetchedMe));
  const loadError = fetchError ? t("candidate:profile.errors.loadFailed") : null;

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <div className="text-white/50">{t("candidate:profile.loading")}</div>
      </div>
    );
  }
  if (loadError || !me) {
    return (
      <div className="mx-auto max-w-2xl">
        <div className={errorAlertClsLg}>
          {loadError ?? t("candidate:profile.errors.loadFailed")}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        isPageTitle
        eyebrow={t("candidate:profile.eyebrow")}
        subtitle={t("candidate:profile.subtitle")}
      />

      {/* ── Profile group ─────────────────────────────────────────────
          Identity sits on a slim, gradient-tinted strip. The
          autofill+resume card below is wider with an internal split
          (2-col on desktop) so phone/LinkedIn and the resume picker
          read as one cluster but visually distinct from identity. */}
      <div className="mt-6 space-y-4">
        <IdentitySection me={me} onChange={setMe} />
        <ApplyAutofillSection me={me} onChange={setMe} />
      </div>

      {/* ── Settings group ────────────────────────────────────────────
          Collapsible — these are account-level controls (password,
          GDPR export), secondary to the profile content above. Default
          collapsed; expanding uses the grid-template-rows 0fr↔1fr
          trick (same as the dashboard's profile-completion expand) so
          the height interpolates without measuring with JS. */}
      <div className="mt-10">
        <button
          type="button"
          onClick={() => setIsSettingsOpen((v) => !v)}
          aria-expanded={isSettingsOpen}
          aria-controls="candidate-settings-panel"
          className="group flex w-full items-center justify-between gap-2 border-b border-white/8 pb-2 transition-colors hover:border-white/15"
        >
          <span className="text-[10px] font-semibold uppercase tracking-widest text-white/50 transition-colors group-hover:text-white/60">
            {t("candidate:profile.settings.title")}
          </span>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className={`size-4 text-white/50 transition-transform duration-200 ease-out ${
              isSettingsOpen ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m6 9 6 6 6-6"
            />
          </svg>
        </button>

        <div
          id="candidate-settings-panel"
          className="grid transition-[grid-template-rows,opacity] duration-200 ease-out"
          style={{
            gridTemplateRows: isSettingsOpen ? "1fr" : "0fr",
            opacity: isSettingsOpen ? 1 : 0,
          }}
        >
          <div className="overflow-hidden">
            {/* Security is roughly as tall as the two data-rights cards
                stacked, so pairing them in one column keeps both columns
                filled. Three cards straight into the grid leaves an empty
                cell beside the last one, and stretches the short export card
                to the password card's height. */}
            <div className="grid items-start gap-3 pt-3 grid-cols-[minmax(0,1fr)] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <SecuritySection onChanged={() => setSessionsKey((k) => k + 1)} />
              <div className="flex flex-col gap-3">
                <DataExportSection />
                <AccountDeletionSection />
              </div>
            </div>
            <div className="mt-3">
              <EmailPreferencesSection me={me} onChange={setMe} />
            </div>
            <div className="mt-3">
              <SessionsSection reloadKey={sessionsKey} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
