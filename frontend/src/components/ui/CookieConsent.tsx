import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import { getConsent, saveConsent, applyGtmConsent } from "@/utils/consent";

import {
  COOKIE_SHEET_VAR,
  OPEN_COOKIE_SETTINGS_EVENT,
  PHONE_QUERY,
  isConsentDeferredPath,
} from "./cookieConsentUtils";

const SETTINGS_ID = "cookie-settings";

const CHOICE_BUTTON =
  "rounded-sm border border-white/15 px-2.5 py-1.5 text-(length:--fs-label) text-white/55 transition-colors hover:border-white/30 hover:text-white/80";

/**
 * First-visit cookie choice. On a phone it is a slim sheet across the bottom
 * edge that publishes its height as --cookie-sheet-h: the page pads its end
 * by it and the sticky apply bars sit on top of it, so it covers neither a
 * form's last field nor the apply button. From `sm` up it is a small card in
 * the corner. It waits out the auth forms (see isConsentDeferredPath).
 */
export default function CookieConsent() {
  const { t } = useTranslation('cookies');
  const { pathname } = useLocation();
  const [isVisible, setIsVisible] = useState(() => getConsent() === null);
  const [isClosing, setIsClosing] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // Off until the visitor turns it on: nothing is pre-ticked before consent.
  const [isAnalyticsEnabled, setIsAnalyticsEnabled] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const switchRef = useRef<HTMLButtonElement>(null);
  // The panel opens above the button that opened it, so the next Tab went on to the choices and
  // the switch was reachable only with Shift+Tab: opening it takes focus to the switch.
  useEffect(() => {
    if (!isSettingsOpen) return;
    switchRef.current?.focus({ preventScroll: true });
  }, [isSettingsOpen]);

  // Reopened from the footer: on the visitor's request, so no page defers it.
  const [isReopened, setIsReopened] = useState(false);
  // What had focus when the footer reopened it, to return to on close.
  const reopenerRef = useRef<HTMLElement | null>(null);

  const isShown = isVisible && (isReopened || !isConsentDeferredPath(pathname));

  useEffect(() => {
    function reopen() {
      reopenerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setIsAnalyticsEnabled(getConsent()?.analytics === true);
      setIsSettingsOpen(true);
      setIsClosing(false);
      setIsReopened(true);
      setIsVisible(true);
    }
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, reopen);
  }, []);

  // Published only while the sheet is up: once it starts sliding away
  // (isClosing) the bars and the page's end follow it down, rather than
  // dropping 260ms later when it unmounts.
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!isShown || isClosing || !sheet) return;
    const root = document.documentElement;
    const phone = window.matchMedia?.(PHONE_QUERY);
    const publish = () => {
      if (phone?.matches) root.style.setProperty(COOKIE_SHEET_VAR, `${sheet.offsetHeight}px`);
      else root.style.removeProperty(COOKIE_SHEET_VAR);
    };
    publish();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(publish);
    ro?.observe(sheet);
    phone?.addEventListener("change", publish);
    return () => {
      ro?.disconnect();
      phone?.removeEventListener("change", publish);
      root.style.removeProperty(COOKIE_SHEET_VAR);
    };
  }, [isShown, isClosing]);

  if (!isShown) return null;

  function dismiss(isAnalytics: boolean) {
    saveConsent({ analytics: isAnalytics });
    applyGtmConsent(isAnalytics);
    setIsClosing(true);
    setTimeout(() => {
      setIsVisible(false);
      setIsSettingsOpen(false);
      setIsReopened(false);
      reopenerRef.current?.focus();
      reopenerRef.current = null;
    }, 260);
  }

  return (
    <section
      ref={sheetRef}
      aria-label={t("cookies:regionLabel")}
      className={`fixed inset-x-0 bottom-0 sm:bottom-4 sm:inset-x-auto sm:end-4 sm:w-80 z-50 ${
        isClosing ? "animate-cookie-down" : "animate-cookie-up"
      }`}
    >
      <div className="overflow-hidden border-t border-white/10 bg-void shadow-2xl sm:rounded-xl sm:border sm:ring-1 sm:ring-white/5">
        {/* Settings panel — animated expand/collapse. Collapsed it is inert, so its
            switch and save button are no hidden Tab stops. */}
        <div
          id={SETTINGS_ID}
          inert={!isSettingsOpen}
          className={`overflow-hidden transition-[max-height,opacity] duration-300 ease-in-out ${
            isSettingsOpen ? "max-h-80 opacity-100" : "max-h-0 opacity-0"
          }`}
        >
          <div className="space-y-4 border-b border-white/8 px-4 pb-4 pt-4">
            {/* Necessary — always on */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white/90">
                  {t("cookies:necessary.title")}
                </p>
                <p className="mt-1 text-(length:--fs-label) leading-relaxed text-white/50">
                  {t("cookies:necessary.description")}
                </p>
              </div>
              <span className="mt-0.5 shrink-0 whitespace-nowrap rounded-full bg-copper/20 px-2 py-0.5 text-(length:--fs-tag) font-medium text-copper-light">
                {t("cookies:alwaysOn")}
              </span>
            </div>

            {/* Analytics — toggleable */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white/90">
                  {t("cookies:analytics.title")}
                </p>
                <p className="mt-1 text-(length:--fs-label) leading-relaxed text-white/50">
                  {t("cookies:analytics.description")}
                </p>
              </div>
              {/* dir="ltr" keeps thumb positioning physical so RTL layout doesn't offset it */}
              <button
                ref={switchRef}
                dir="ltr"
                type="button"
                role="switch"
                aria-checked={isAnalyticsEnabled}
                aria-label={t("cookies:analytics.title")}
                onClick={() => setIsAnalyticsEnabled((v) => !v)}
                className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-copper/60 ${
                  isAnalyticsEnabled ? "bg-copper" : "bg-white/20"
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform duration-200 ${
                    isAnalyticsEnabled ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => dismiss(isAnalyticsEnabled)}
              className="w-full rounded-sm bg-copper/15 py-1.5 text-xs font-medium text-copper-light transition-colors hover:bg-copper/25"
            >
              {t("cookies:savePreferences")}
            </button>
          </div>
        </div>

        {/* Main card */}
        <div className="px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:py-3.5">
          {/* Header — dropped on the phone sheet to keep it slim */}
          <div className="mb-2.5 hidden items-center gap-2 sm:flex">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="shrink-0 text-copper"
              aria-hidden
            >
              {/* Cookie body — slightly organic shape */}
              <path
                d="M12 2C15 1.5 19 3.5 20.5 7C22 10 21.5 14 19.5 17C17.5 20 14 22 11 21.5C8 21 5 18.5 3.5 15.5C2 12.5 2.5 8.5 4.5 6C6.5 3.5 9 2.5 12 2Z"
                opacity="0.2"
              />
              <path
                d="M12 2C15 1.5 19 3.5 20.5 7C22 10 21.5 14 19.5 17C17.5 20 14 22 11 21.5C8 21 5 18.5 3.5 15.5C2 12.5 2.5 8.5 4.5 6C6.5 3.5 9 2.5 12 2Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              {/* Chocolate chips — rotated ellipses for a natural look */}
              <ellipse cx="8.5" cy="8.5" rx="1.5" ry="1"   transform="rotate(-25 8.5 8.5)" />
              <ellipse cx="14"  cy="7.5" rx="1.3" ry="0.9" transform="rotate(20 14 7.5)"   />
              <ellipse cx="7"   cy="14"  rx="1.3" ry="0.9" transform="rotate(35 7 14)"     />
              <ellipse cx="14.5" cy="14" rx="1.5" ry="1"   transform="rotate(-15 14.5 14)" />
              <ellipse cx="11"  cy="17.5" rx="1.1" ry="0.8" transform="rotate(10 11 17.5)" />
              {/* Crumb dots */}
              <circle cx="11"  cy="11" r="0.5" />
              <circle cx="16.5" cy="11" r="0.4" />
            </svg>
            <span className="text-(length:--fs-tag) font-semibold uppercase tracking-widest text-copper">
              {t("cookies:heading")}
            </span>
          </div>

          {/* Readable size on the phone sheet; the corner card keeps its small print. */}
          <p className="mb-2 text-sm leading-relaxed text-white/50 sm:mb-3 sm:text-(length:--fs-label)">
            {t("cookies:banner")}
          </p>

          {/* Action row */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsSettingsOpen((v) => !v)}
              aria-expanded={isSettingsOpen}
              aria-controls={SETTINGS_ID}
              className="shrink-0 text-(length:--fs-label) text-white/50 underline underline-offset-2 transition-colors hover:text-white/65"
            >
              {t("cookies:settings")}
            </button>
            {/* Accept and reject carry the same quiet outline: an equal
                choice, and the page's one copper accent stays on its own
                action (the apply bar sits right above this sheet). */}
            <div className="flex flex-1 justify-end gap-2">
              <button type="button" onClick={() => dismiss(false)} className={CHOICE_BUTTON}>
                {t("cookies:essentialOnly")}
              </button>
              <button type="button" onClick={() => dismiss(true)} className={CHOICE_BUTTON}>
                {t("cookies:acceptAll")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
