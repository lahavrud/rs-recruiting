import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import QRCode from "qrcode";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import LoadError from "@/components/admin/patterns/LoadError";
import PageTitle from "@/components/admin/patterns/PageTitle";
import Button from "@/components/ui/Button";
import Field from "@/components/ui/Field";
import Icon from "@/components/ui/Icon";
import Logo from "@/components/ui/Logo";
import Skeleton from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import { usePageTitle } from "@/hooks/usePageTitle";
import { ADMIN_INPUT_CLS } from "@/styles/forms";
import { apiErrorInfo, normalizeTotp, TOTP_LENGTH } from "@/utils/mfa";

import RecoveryCodesList from "./components/RecoveryCodesList";
import { ADMIN_HOME_PATH, MFA_SETUP_PATH, useMfaEnrolment } from "./useMfaEnrolment";

const QR_SIZE_PX = 200;
// Base32 keys are typed by hand from this screen: groups of 4 read easier.
const KEY_GROUP_RE = /.{1,4}/g;
const COPIED_RESET_MS = 2000;
const CODE_ID = "mfa-setup-code";

type SetupState =
  | { step: "loading" }
  | { step: "error" }
  | { step: "scan"; secret: string; qrDataUrl: string }
  | { step: "done"; recoveryCodes: string[] };

/**
 * Admin TOTP enrolment (#1177): scan, confirm with a code, save recovery
 * codes. An admin without MFA is routed here by the guards and the API.
 */
export default function MfaSetupPage() {
  const { t } = useTranslation(["admin", "ui"]);
  usePageTitle(t("admin:mfa.setup.title"));
  const { refreshUserFromToken, logout } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState<SetupState>({ step: "loading" });
  const [code, setCode] = useState("");
  // A wrong code is the field's error; anything else (rate limit, a failure) belongs to the form.
  const [formError, setFormError] = useState<{ message: string; field: boolean } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const [isKeyCopied, setIsKeyCopied] = useState(false);
  const [isLeaveBlocked, setIsLeaveBlocked] = useState(false);
  const doneHeadingRef = useRef<HTMLHeadingElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const alertRef = useRef<HTMLParagraphElement>(null);
  const { start: startEnrolment, confirm: confirmEnrolment } = useMfaEnrolment();

  /** Let the app see the stored token's new mfa claim; a bad one logs out. */
  const adoptStoredToken = useCallback(() => {
    try {
      refreshUserFromToken();
    } catch {
      navigate("/login", { replace: true });
    }
  }, [navigate, refreshUserFromToken]);

  // `navigate` can change identity when the page navigates (the Back hold
  // below does), re-running this effect; only the first live run may act on
  // the start result, or a later run would put the page back on the scan
  // step and hide the recovery codes.
  const isStartSettledRef = useRef(false);

  useEffect(() => {
    let isActive = true;
    startEnrolment()
      .then(async ({ secret, otpauth_uri }) => {
        const qrDataUrl = await QRCode.toDataURL(otpauth_uri, {
          margin: 1,
          width: QR_SIZE_PX,
        });
        if (!isActive || isStartSettledRef.current) return;
        isStartSettledRef.current = true;
        setState({ step: "scan", secret, qrDataUrl });
      })
      .catch((err) => {
        if (!isActive || isStartSettledRef.current) return;
        isStartSettledRef.current = true;
        // Already enrolled (stale token): nothing to set up here.
        if (apiErrorInfo(err).status === 409) {
          adoptStoredToken();
          navigate(ADMIN_HOME_PATH, { replace: true });
          return;
        }
        setState({ step: "error" });
      });
    return () => {
      isActive = false;
    };
  }, [navigate, adoptStoredToken, startEnrolment]);

  // The codes are shown once: until they're saved, nothing may leave them.
  // The page has no app nav (bare shell); closing the tab gets the browser's
  // warning, and Back is held by an extra same-URL history entry that is
  // re-armed on every Back. (BrowserRouter has no useBlocker.)
  const isCodesUnsaved = state.step === "done" && !isAcknowledged;
  useEffect(() => {
    if (!isCodesUnsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const holdBack = () => {
      navigate(MFA_SETUP_PATH, { state: { holdsRecoveryCodes: true } });
      setIsLeaveBlocked(true);
    };
    // Arm once: unticking and re-ticking "saved" must not stack entries.
    const usr = (
      window.history.state as { usr?: { holdsRecoveryCodes?: boolean } } | null
    )?.usr;
    if (!usr?.holdsRecoveryCodes) {
      navigate(MFA_SETUP_PATH, { state: { holdsRecoveryCodes: true } });
    }
    window.addEventListener("beforeunload", warn);
    window.addEventListener("popstate", holdBack);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("popstate", holdBack);
    };
  }, [isCodesUnsaved, navigate]);

  useEffect(() => {
    if (state.step === "done") doneHeadingRef.current?.focus();
  }, [state.step]);

  useEffect(() => {
    if (!isKeyCopied) return;
    const timer = setTimeout(() => setIsKeyCopied(false), COPIED_RESET_MS);
    return () => clearTimeout(timer);
  }, [isKeyCopied]);

  async function handleConfirm(e: FormEvent) {
    e.preventDefault();
    // Enter still submits while the button is pending or there is no whole code yet.
    if (isSubmitting || code.length < TOTP_LENGTH) return;
    setFormError(null);
    setIsSubmitting(true);
    try {
      const { recovery_codes } = await confirmEnrolment(code);
      setState({ step: "done", recoveryCodes: recovery_codes });
      // MFA is on now: adopt the token at once, so leaving this page (any
      // nav link) can't bounce back here and lose the one-time codes.
      adoptStoredToken();
    } catch (err) {
      const { status, detail } = apiErrorInfo(err);
      if (status === 401 && detail === "invalid_mfa_code") {
        setFormError({ message: t("admin:mfa.setup.invalidCode"), field: true });
      } else if (status === 429) {
        setFormError({ message: t("admin:mfa.setup.tooManyAttempts"), field: false });
      } else {
        setFormError({ message: t("admin:mfa.setup.confirmError"), field: false });
      }
      setCode("");
    } finally {
      setIsSubmitting(false);
    }
  }

  // A refused code: focus its field (under which the error reads); any other failure: the alert.
  useEffect(() => {
    if (!formError) return;
    if (formError.field) codeRef.current?.focus();
    else alertRef.current?.focus();
  }, [formError]);

  async function handleCopyKey(secret: string) {
    try {
      await navigator.clipboard.writeText(secret);
      setIsKeyCopied(true);
    } catch {
      // Clipboard blocked: the key is on screen to type.
    }
  }

  const fieldError = formError?.field ? formError.message : undefined;
  const formAlert = formError && !formError.field ? formError.message : null;

  return (
    // Bare (no app nav), in the admin theme like every signed-in /admin/* route: AppShell sets it.
    <div className="flex min-h-screen justify-center bg-surface px-4 py-8 sm:items-center">
      <div className="w-full max-w-xl">
        <div className="mb-8 flex items-center justify-between">
          <Logo size={32} />
          {state.step !== "done" && (
            <Button type="button" variant="quiet" size="control-sm" onClick={logout}>
              {t("ui:header.logout")}
            </Button>
          )}
        </div>
        {/* The code field (or the done step's heading) takes focus itself, so the title doesn't. */}
        <PageTitle
          as="div"
          hairline
          focusOnArrival={false}
          title={t("admin:mfa.setup.title")}
          subtitle={state.step === "done" ? undefined : t("admin:mfa.setup.subtitle")}
        />

        {state.step === "loading" && (
          <div role="status" aria-busy="true" className="space-y-4">
            <span className="sr-only">{t("admin:mfa.setup.loading")}</span>
            <Skeleton shape="line" className="h-5 w-3/4" />
            <Skeleton className="mx-auto size-[200px]" />
            <Skeleton className="h-control w-full" />
          </div>
        )}

        {state.step === "error" && (
          <LoadError message={t("admin:mfa.setup.loadError")} onRetry={() => window.location.reload()} />
        )}

        {state.step === "scan" && (
          <form noValidate className="divide-y divide-line border-b border-line" onSubmit={handleConfirm}>
            {/* The title's hairline opens the steps, so only dividers and a closing rule follow. */}
            <section aria-labelledby="mfa-setup-scan" className="space-y-4 pb-6">
              <h2 id="mfa-setup-scan" className="max-w-[62ch] text-body font-medium text-fg">
                {t("admin:mfa.setup.step1")}
              </h2>
              {/* The QR keeps its own white quiet zone (margin 1), which every scanner needs. */}
              <img
                src={state.qrDataUrl}
                alt={t("admin:mfa.setup.qrAlt")}
                width={QR_SIZE_PX}
                height={QR_SIZE_PX}
                className="mx-auto rounded-control"
              />
              <p className="text-small text-fg-muted">{t("admin:mfa.setup.manualKey")}</p>
              <div className="flex items-center gap-2">
                <code
                  dir="ltr"
                  className="block min-w-0 flex-1 rounded-control border border-line bg-surface-sunken px-3 py-2 text-center font-mono text-body tracking-wide text-fg wrap-anywhere"
                  data-testid="mfa-secret"
                >
                  {state.secret.match(KEY_GROUP_RE)?.join(" ")}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  size="control-sm"
                  onClick={() => handleCopyKey(state.secret)}
                >
                  {isKeyCopied
                    ? t("admin:mfa.setup.done.copied")
                    : t("admin:mfa.setup.copyKey")}
                </Button>
              </div>
            </section>

            <section aria-labelledby="mfa-setup-code-step" className="space-y-4 py-6">
              <h2 id="mfa-setup-code-step" className="max-w-[62ch] text-body font-medium text-fg">
                {t("admin:mfa.setup.step2")}
              </h2>
              <Field id={CODE_ID} label={t("admin:mfa.setup.codeLabel")} error={fieldError} className="max-w-64">
                <input
                  ref={codeRef}
                  id={CODE_ID}
                  dir="ltr"
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="123456"
                  value={code}
                  onChange={(e) => {
                    setCode(normalizeTotp(e.target.value));
                    // A new code answers the refusal of the old one.
                    if (formError?.field) setFormError(null);
                  }}
                  className={`text-center tracking-widest ${ADMIN_INPUT_CLS}`}
                />
              </Field>
              {formAlert && (
                <p ref={alertRef} role="alert" tabIndex={-1} className="text-small text-destructive outline-none">
                  {formAlert}
                </p>
              )}
              <Button
                type="submit"
                size="control"
                pending={isSubmitting}
                inactive={code.length < TOTP_LENGTH}
              >
                {isSubmitting
                  ? t("admin:mfa.setup.confirming")
                  : t("admin:mfa.setup.confirm")}
              </Button>
            </section>
          </form>
        )}

        {state.step === "done" && (
          <section aria-labelledby="mfa-setup-codes" className="space-y-5 border-b border-line pb-6">
            <p className="flex items-center gap-2 text-small text-success">
              <Icon name="check" size="sm" />
              {t("admin:mfa.setup.done.enabled")}
            </p>
            <h2
              id="mfa-setup-codes"
              ref={doneHeadingRef}
              tabIndex={-1}
              className="text-body font-medium text-fg outline-none"
            >
              {t("admin:mfa.setup.done.title")}
            </h2>
            <p className="max-w-[62ch] text-body text-fg">{t("admin:mfa.setup.done.body")}</p>
            <RecoveryCodesList codes={state.recoveryCodes} />
            {isLeaveBlocked && isCodesUnsaved && (
              <p role="alert" className="text-small text-warning">
                {t("admin:mfa.setup.done.saveFirst")}
              </p>
            )}
            <p className="max-w-[62ch] text-small text-fg-muted">
              {t("admin:mfa.setup.done.lostBoth")}
            </p>
            <label className="flex min-h-control-sm cursor-pointer items-center gap-3 text-body text-fg">
              <input
                type="checkbox"
                checked={isAcknowledged}
                onChange={(e) => setIsAcknowledged(e.target.checked)}
                className="size-4 shrink-0 cursor-pointer accent-action"
              />
              {t("admin:mfa.setup.done.ack")}
            </label>
            <Button
              type="button"
              size="control"
              inactive={!isAcknowledged}
              onClick={() => navigate(ADMIN_HOME_PATH, { replace: true })}
            >
              {t("admin:mfa.setup.done.continue")}
            </Button>
          </section>
        )}
      </div>
    </div>
  );
}
