import { useEffect, useRef, useState, type ReactNode } from "react";

import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon, { type IconName } from "@/components/ui/Icon";
import { buttonClass } from "@/components/ui/interaction";
import Tooltip from "@/components/ui/Tooltip";
import { useModalFocus } from "@/hooks/useModalFocus";
import { buildResumeDownloadName, downloadOrShareBlob, isIOS } from "@/utils/resume";

import { cvKindOf } from "../cvReaderUtils";
import { readerPixelBudget } from "../cvZoomUtils";
import {
  fileKeyOf,
  isMissingFile,
  loadResume,
  type ResumeSource,
} from "../resumeCache";
import CvLoadingCue from "./CvLoadingCue";
import CvPane from "./CvPane";

/** No ink this long after the reader opened: show the placeholder lines (a cached CV draws well before). */
const CUE_AFTER_MS = 400;

type State =
  | { kind: "loading" }
  | { kind: "ready"; src: ResumeSource }
  | { kind: "missing" }
  | { kind: "error" };

/** An icon-only action in the reader's bar: its name is its tooltip's words. */
function BarAction({
  icon,
  label,
  onClick,
  href,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  href?: string;
}) {
  const body = (
    <>
      <Icon name={icon} />
      {/* The bar's actions sit at the screen's end edge: the tip opens inward. */}
      <Tooltip label={label} align="end" touchFocus={false} />
    </>
  );
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={label}
        className={`${buttonClass({ variant: "quiet", size: "icon" })} group relative`}
      >
        {body}
      </a>
    );
  }
  return (
    <Button
      type="button"
      variant="quiet"
      size="icon"
      onClick={onClick}
      aria-label={label}
      className="group relative"
    >
      {body}
    </Button>
  );
}

/** A sentence in the middle of the paper, with what can be done instead. */
function Notice({
  heading,
  detail,
  children,
}: {
  heading: string;
  detail?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
      <p className="max-w-[62ch] text-body font-medium text-fg">{heading}</p>
      {detail && <p className="max-w-[62ch] text-small text-fg-muted">{detail}</p>}
      {children && (
        <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>
      )}
    </div>
  );
}

/**
 * The admin's full-screen CV reader on a phone (and on iOS at any width): the desk's own renderer
 * (CvPane: pdf.js on the paper sheet, the zoom bar, pinch) over the whole screen, with "previous" and
 * "next" page buttons, a close, and the file itself (download, or the share sheet on iOS; open the
 * original in a new tab where the browser can show it). The bytes come from the resume cache, so
 * nothing is downloaded until the reader opens, and a CV opened before is not fetched again.
 *
 * A DOCX is never drawn (as on the desk): the reader says so and offers the download. A PDF that
 * pdf.js cannot open gets the same. A file storage no longer has (404) is said, and the opener told
 * (`onNotFound`), so the sheet can say it after the reader closes.
 *
 * Modal: the rest of the page is inert while it is open, focus starts on the reader itself (named for
 * the candidate; on the close, a touch screen would show its tooltip over the CV), Escape closes it,
 * and focus goes back to the control that opened it (useModalFocus).
 */
export default function CvReader({
  resumePath,
  name,
  onClose,
  onNotFound,
}: {
  resumePath: string;
  name: string;
  onClose: () => void;
  onNotFound?: () => void;
}) {
  const { t } = useTranslation(["admin", "common", "resume"]);
  const panel = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [inked, setInked] = useState(false);
  const [late, setLate] = useState(false);
  // Read once, at open: a rotation keeps the screen's area, and a new budget would redraw every page.
  const [budget] = useState(() =>
    readerPixelBudget({ width: window.innerWidth, height: window.innerHeight, dpr: window.devicePixelRatio || 1 }),
  );
  const notFound = useRef(onNotFound);
  useEffect(() => {
    notFound.current = onNotFound;
  }, [onNotFound]);

  useModalFocus({
    open: true,
    onClose,
    keep: [panel],
    initialFocus: () => panel.current,
  });

  // The page behind must not scroll under the reader (iOS chains a flick at the sheet's end to it).
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadResume(resumePath)
      .then((src) => {
        if (!cancelled) setState({ kind: "ready", src });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const missing = isMissingFile(err);
        setState({ kind: missing ? "missing" : "error" });
        if (missing) notFound.current?.();
      });
    return () => {
      cancelled = true;
    };
  }, [resumePath, attempt]);

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), CUE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  const src = state.kind === "ready" ? state.src : null;
  const blob = src?.blob ?? null;
  const download = () => {
    if (blob)
      void downloadOrShareBlob(
        blob,
        buildResumeDownloadName(name, fileKeyOf(resumePath), blob.type),
      );
  };
  // iOS opens no blob: URL in a new tab; its download is the share sheet, which also previews it.
  const original = src?.kind === "pdf" && !isIOS() ? src.url : undefined;
  const title = t("admin:jobPage.cv.iframeTitle", { name });
  const drawing = src?.kind === "pdf" && !failed;

  let body: ReactNode;
  if (state.kind === "missing") {
    body = <Notice heading={t("resume:notFound")} detail={t("resume:notFoundDetail")} />;
  } else if (state.kind === "error") {
    body = (
      <Notice heading={t("admin:jobPage.cv.error")}>
        <Button
          type="button"
          variant="secondary"
          size="control"
          onClick={() => setAttempt((n) => n + 1)}
        >
          {t("common:retry")}
        </Button>
      </Notice>
    );
  } else if (src && !drawing) {
    body = (
      <Notice
        heading={
          src.kind === "other"
            ? t("resume:unsupportedTitle")
            : t("admin:jobPage.cv.unavailable")
        }
        detail={t("resume:unsupportedSubtitle")}
      >
        <Button type="button" variant="primary" size="control" onClick={download} className="gap-2">
          <Icon name="download" />
          {t("admin:jobPage.cv.download")}
        </Button>
        {original && (
          <a
            href={original}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass({ variant: "secondary", size: "control" })}
          >
            {t("admin:jobPage.cv.openOriginal")}
          </a>
        )}
      </Notice>
    );
  } else if (src?.kind === "pdf") {
    body = (
      <CvPane
        blob={src.blob}
        title={title}
        pageNav
        maxPixels={budget}
        onFail={() => setFailed(true)}
        onReady={() => setInked(true)}
      />
    );
  } else {
    body = (
      <span
        role="status"
        aria-label={t("admin:jobPage.cv.loading")}
        className="sr-only"
      />
    );
  }

  const kind = cvKindOf(resumePath);
  return createPortal(
    <div
      ref={panel}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      // Inside the admin theme (on <html>); the sheet below nests the paper theme.
      className="fixed inset-0 z-[70] flex flex-col bg-surface text-fg outline-none"
    >
      <header className="flex shrink-0 items-center gap-1 border-b border-line py-1 ps-4 pe-1">
        <div className="min-w-0 flex-1">
          <p className="text-meta text-fg-muted">
            {kind === "other"
              ? t("admin:jobPage.cv.sheetTitle")
              : `${t("admin:jobPage.cv.sheetTitle")} · ${t(`admin:jobPage.cv.kind.${kind}`)}`}
          </p>
          <h2 className="truncate text-body font-medium text-fg">
            <span dir="auto">{name}</span>
          </h2>
        </div>
        {/* Only while drawing: otherwise the download is the notice's own button. */}
        {blob && drawing && (
          <BarAction
            icon="download"
            label={t("admin:jobPage.cv.download")}
            onClick={download}
          />
        )}
        {original && drawing && (
          <BarAction
            icon="external"
            label={t("admin:jobPage.cv.openOriginal")}
            href={original}
          />
        )}
        <Button
          type="button"
          variant="quiet"
          size="icon"
          onClick={onClose}
          aria-label={t("common:close")}
          className="group relative"
        >
          <Icon name="close" />
          <Tooltip label={t("common:close")} align="end" touchFocus={false} />
        </Button>
      </header>
      <div data-theme="paper" className="relative min-h-0 flex-1 bg-surface text-fg">
        {body}
        {(state.kind === "loading" || drawing) && (
          <CvLoadingCue visible={late && !inked} />
        )}
      </div>
    </div>,
    document.body,
  );
}
