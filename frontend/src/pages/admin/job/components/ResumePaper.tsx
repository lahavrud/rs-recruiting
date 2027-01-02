import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { ResumeViewer } from "@/components/ui/ResumeViewer";
import Tooltip from "@/components/ui/Tooltip";
import { isIOS } from "@/utils/resume";

import { isMissingFile, loadResume } from "../resumeCache";
import CvPane from "./CvPane";

/** The sheet: a nested paper theme (design/theme-paper.css), so it paints with the semantic tokens. */
const SHEET = "bg-surface text-fg shadow-paper";
/** Chromium's PDF viewer frames the page with a dark margin; cropping it keeps the sheet paper-coloured. */
const VIEWER_CROP_PX = 14;
/** How long the viewer needs after `load` to paint the page over its own dark background. */
const VIEWER_SETTLE_MS = 250;
/** No ink on the sheet this long after it appeared: show the placeholder lines. (An advance draws in ~150ms: never shown.) */
const CUE_AFTER_MS = 400;

/** Four faint lines in the shape of a page header, on the paper; no spinner. Fades as the page fades in. */
function LoadingCue({ visible }: { visible: boolean }) {
  return (
    <div
      aria-hidden="true"
      data-testid="cv-cue"
      data-visible={visible}
      className={`pointer-events-none absolute inset-0 space-y-3 px-10 pt-12 transition-opacity duration-150 ${visible ? "opacity-100" : "opacity-0"}`}
    >
      <div className="h-5 w-2/5 rounded-sm bg-fg/10" />
      <div className="h-3 w-3/5 rounded-sm bg-fg/8" />
      <div className="h-3 w-4/5 rounded-sm bg-fg/8" />
      <div className="h-3 w-2/3 rounded-sm bg-fg/8" />
    </div>
  );
}

/** Full-screen reader, opened by the margin button (wide) or the sheet's action (phone). */
function useReader(resumePath: string, name: string, onNotFound?: () => void) {
  const [open, setOpen] = useState(false);
  return {
    open: () => setOpen(true),
    viewer: open ? (
      <ResumeViewer resumePath={resumePath} candidateName={name} onClose={() => setOpen(false)} onNotFound={onNotFound} />
    ) : null,
  };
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

/** Phones and files that cannot render inline: the sheet offers only the full-screen reader. */
function PaperPanel({ resumePath, name, message }: { resumePath: string; name: string; message?: string }) {
  const { t } = useTranslation("admin");
  // A phone does not download the CV until asked, so it learns the file is gone from the reader.
  const [missing, setMissing] = useState(false);
  const reader = useReader(resumePath, name, () => setMissing(true));
  if (missing) {
    return (
      <>
        <MissingSheet />
        {reader.viewer}
      </>
    );
  }
  return (
    <div data-theme="paper" className={`${SHEET} flex min-h-40 flex-col items-start justify-center gap-3 p-6`}>
      {message && <p className="text-body text-fg-muted">{message}</p>}
      <button
        type="button"
        onClick={reader.open}
        className="inline-flex h-11 items-center rounded-sm bg-fg/8 px-4 text-body font-medium text-fg outline-offset-2 transition-colors hover:bg-fg/14"
      >
        {t("admin:jobPage.cv.read")}
      </button>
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
  const reader = useReader(resumePath, name);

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
    return <PaperPanel resumePath={resumePath} name={name} message={t("admin:jobPage.cv.unavailable")} />;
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
        <LoadingCue visible={late && !(engine === "iframe" ? shown : inked)} />
      </div>
      {reader.viewer}
    </div>
  );
}

/**
 * The CV as paper. Wide screens render the PDF inline on a light sheet, above
 * the fold, with a square expand button in the margin; phones (and iOS, which
 * cannot render PDFs in an iframe) get the sheet with the full-screen reader.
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
  if (!isWide || isIOS()) return <PaperPanel key={resumePath} resumePath={resumePath} name={name} />;
  return <InlinePdf key={resumePath} resumePath={resumePath} name={name} />;
}
