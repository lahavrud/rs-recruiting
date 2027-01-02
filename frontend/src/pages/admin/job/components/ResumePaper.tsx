import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { ResumeViewer } from "@/components/ui/ResumeViewer";
import Tooltip from "@/components/ui/Tooltip";

import { cvKindOf, usesPhoneReader } from "../cvReaderUtils";
import { isMissingFile, loadResume } from "../resumeCache";
import CvLoadingCue from "./CvLoadingCue";
import CvPane from "./CvPane";
import CvReader from "./CvReader";

/** The sheet: a nested paper theme (design/theme-paper.css), so it paints with the semantic tokens. */
const SHEET = "bg-surface text-fg shadow-paper";
/** Chromium's PDF viewer frames the page with a dark margin; cropping it keeps the sheet paper-coloured. */
const VIEWER_CROP_PX = 14;
/** How long the viewer needs after `load` to paint the page over its own dark background. */
const VIEWER_SETTLE_MS = 250;
/** No ink on the sheet this long after it appeared: show the placeholder lines. (An advance draws in ~150ms: never shown.) */
const CUE_AFTER_MS = 400;

/**
 * Full-screen reader, opened by the margin button (wide) or the sheet's action. A wide screen gets the
 * ResumeViewer (the browser's own PDF viewer: text selection, find); a phone and iOS get CvReader,
 * this sheet's renderer full screen (usesPhoneReader).
 */
function useReader(resumePath: string, name: string, phone: boolean, onNotFound?: () => void) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  let viewer = null;
  if (open && phone) viewer = <CvReader resumePath={resumePath} name={name} onClose={close} onNotFound={onNotFound} />;
  else if (open) viewer = <ResumeViewer resumePath={resumePath} candidateName={name} onClose={close} onNotFound={onNotFound} />;
  return { open: () => setOpen(true), viewer };
}

/**
 * The application names a file that storage no longer has (an earlier bug deleted files still in use).
 * Said quietly on the sheet, with nothing to open; the replace action sits just below it.
 */
function MissingSheet() {
  const { t } = useTranslation("admin");
  return (
    <div data-theme="paper" role="status" className={`${SHEET} flex min-h-40 items-center p-6`}>
      <p className="text-body text-fg-muted">{t("admin:jobPage.cv.missing")}</p>
    </div>
  );
}

/**
 * Phones, iOS and files that cannot render inline: the sheet says what the file is (from its name, so
 * a phone downloads nothing until asked) and offers the full-screen reader.
 */
function PaperPanel({ resumePath, name, phone, message }: { resumePath: string; name: string; phone: boolean; message?: string }) {
  const { t } = useTranslation("admin");
  // A phone does not download the CV until asked, so it learns the file is gone from the reader.
  const [missing, setMissing] = useState(false);
  const reader = useReader(resumePath, name, phone, () => setMissing(true));
  const kind = cvKindOf(resumePath);
  if (missing) {
    return (
      <>
        <MissingSheet />
        {reader.viewer}
      </>
    );
  }
  return (
    <div data-theme="paper" className={`${SHEET} flex flex-wrap items-center gap-x-4 gap-y-3 p-5`}>
      <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
        <Icon name="cv" size="lg" className="shrink-0 text-fg-muted" />
        <div className="min-w-0">
          <p className="text-body font-medium text-fg">
            {t("admin:jobPage.cv.sheetTitle")}
            {kind !== "other" && (
              <span className="font-normal text-fg-muted">{` · ${t(`admin:jobPage.cv.kind.${kind}`)}`}</span>
            )}
          </p>
          {message && <p className="text-small text-fg-muted">{message}</p>}
        </div>
      </div>
      <Button type="button" variant="secondary" size="control" onClick={reader.open}>
        {t("admin:jobPage.cv.read")}
      </Button>
      {reader.viewer}
    </div>
  );
}

/**
 * The PDF on the sheet, drawn by pdf.js (PdfSheet) so that no dark frame can show; if pdf.js cannot
 * open the file, the browser's viewer in an iframe takes over (today's behaviour): the sheet stays
 * paper-coloured until it has loaded and settled, then the PDF fades in.
 */
function InlinePdf({ resumePath, name }: { resumePath: string; name: string }) {
  const { t } = useTranslation(["admin", "common"]);
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; url: string; blob: Blob } | { kind: "fallback" } | { kind: "missing" }
  >({ kind: "loading" });
  const [engine, setEngine] = useState<"pdfjs" | "iframe">("pdfjs");
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState(false);
  const [inked, setInked] = useState(false);
  const [late, setLate] = useState(false);
  const reader = useReader(resumePath, name, false);

  useEffect(() => {
    let cancelled = false;
    loadResume(resumePath)
      .then((src) => {
        if (!cancelled) setState(src.kind === "pdf" ? { kind: "ready", url: src.url, blob: src.blob } : { kind: "fallback" });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ kind: isMissingFile(err) ? "missing" : "fallback" });
      });
    return () => {
      cancelled = true;
    };
  }, [resumePath]);

  // A sheet still empty after CUE_AFTER_MS says it is loading, so blank paper is not read as "this CV is empty".
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), CUE_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);

  // The PDF viewer paints its dark chrome for a moment after `load`: keep the paper over it until it has settled.
  useEffect(() => {
    if (!loaded) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = setTimeout(() => setShown(true), VIEWER_SETTLE_MS);
      });
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [loaded]);

  if (state.kind === "missing") return <MissingSheet />;
  if (state.kind === "fallback") {
    return <PaperPanel resumePath={resumePath} name={name} phone={false} message={t("admin:jobPage.cv.unavailable")} />;
  }
  const expand = (cls: string) => (
    <Button
      type="button"
      variant="quiet"
      onClick={reader.open}
      aria-label={t("admin:jobPage.cv.open")}
      size="icon"
      className={`group relative ${cls}`.trim()}
    >
      <Icon name="expand" />
      {/* Pinned to its end edge: it opens over the sheet, never past the desk's edge. */}
      <Tooltip label={t("admin:jobPage.cv.open")} align="end" />
    </Button>
  );
  return (
    <div className="relative">
      {/* Beside the sheet when the desk has a margin for it, above it otherwise; never over the CV. */}
      {/* The desk (a size container, no padding of its own) is 904px wide on a 1360px screen: from there the sheet has a margin. */}
      <div className="mb-1 flex justify-end @min-[904px]/desk:hidden">{expand("")}</div>
      <div className="absolute top-0 hidden start-full ms-2 @min-[904px]/desk:block">{expand("")}</div>
      <div data-theme="paper" className={`${SHEET} relative h-[78vh] min-h-[560px] w-full overflow-hidden`}>
        {state.kind === "ready" && engine === "pdfjs" ? (
          <CvPane blob={state.blob} title={t("admin:jobPage.cv.iframeTitle", { name })} onFail={() => setEngine("iframe")} onReady={() => setInked(true)} />
        ) : state.kind === "ready" ? (
          <iframe
            src={`${state.url}#toolbar=0&navpanes=0&view=FitH`}
            title={t("admin:jobPage.cv.iframeTitle", { name })}
            onLoad={() => setLoaded(true)}
            style={{
              position: "absolute",
              inset: `-${VIEWER_CROP_PX}px`,
              width: `calc(100% + ${2 * VIEWER_CROP_PX}px)`,
              height: `calc(100% + ${2 * VIEWER_CROP_PX}px)`,
            }}
            className={`border-0 transition-opacity duration-150 ${shown ? "opacity-100" : "opacity-0"}`}
          />
        ) : (
          <span role="status" aria-label={t("common:loading")} className="sr-only" />
        )}
        <CvLoadingCue visible={late && !(engine === "iframe" ? shown : inked)} />
      </div>
      {reader.viewer}
    </div>
  );
}

/**
 * The CV as paper. Wide screens render the PDF inline on a light sheet, above
 * the fold, with a square expand button in the margin; phones (and iOS, which
 * cannot render PDFs in an iframe) get a short sheet that opens the phone reader
 * (CvReader), so a phone downloads the CV only when asked.
 */
export default function ResumePaper({
  resumePath,
  name,
  isWide,
}: {
  resumePath: string | null;
  name: string;
  isWide: boolean;
}) {
  const { t } = useTranslation("admin");
  if (!resumePath) {
    return (
      <div data-theme="paper" className={SHEET}>
        <p className="p-6 text-body text-fg-muted">{t("admin:jobPage.cv.none")}</p>
      </div>
    );
  }
  if (usesPhoneReader(isWide)) {
    const message = cvKindOf(resumePath) === "pdf" ? undefined : t("admin:jobPage.cv.unavailable");
    return <PaperPanel key={resumePath} resumePath={resumePath} name={name} phone message={message} />;
  }
  return <InlinePdf key={resumePath} resumePath={resumePath} name={name} />;
}
