import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import LegalProse from "@/components/ui/LegalProse";

/**
 * The full text behind a consent box. Only the accept button in its footer
 * ticks the box: closing it (the X or a click outside) leaves the box as it
 * was, since reading the text is not agreeing to it.
 */
function LegalModal({
  titleKey,
  bodyKey,
  acceptKey,
  onClose,
  onAccept,
}: {
  titleKey: string;
  bodyKey: string;
  acceptKey: string;
  onClose: () => void;
  onAccept: () => void;
}) {
  const { t } = useTranslation(["auth", "common", "publicJobs"]);
  return createPortal(
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-xl border border-white/10 bg-card shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-white/8 px-5 py-3.5">
          <h2 className="text-sm font-medium text-white/80">{t(titleKey)}</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-white/50 transition hover:text-white/70"
            aria-label={t("common:close")}
          >
            ✕
          </button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 [scrollbar-width:thin]">
          <LegalProse bodyKey={bodyKey} />
        </div>
        <div className="shrink-0 border-t border-white/8 px-5 py-3 text-left">
          <button
            type="button"
            onClick={onAccept}
            className="rounded-sm bg-action px-5 py-2 text-sm font-medium text-on-action transition hover:bg-action-hover"
          >
            {t(acceptKey)}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type ConsentModalProps = { onClose: () => void; onAccept: () => void };

export function PrivacyModal({ onClose, onAccept }: ConsentModalProps) {
  return (
    <LegalModal
      titleKey="publicJobs:application.privacyConsentTitle"
      bodyKey="legal:privacy.body"
      acceptKey="publicJobs:application.privacyConsentAccept"
      onClose={onClose}
      onAccept={onAccept}
    />
  );
}

export function TermsModal({ onClose, onAccept }: ConsentModalProps) {
  return (
    <LegalModal
      titleKey="publicJobs:application.termsConsentTitle"
      bodyKey="legal:terms.body"
      acceptKey="publicJobs:application.termsConsentAccept"
      onClose={onClose}
      onAccept={onAccept}
    />
  );
}
