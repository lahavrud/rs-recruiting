import { useEffect, useRef, useState } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { ResumeViewer } from "@/components/ui/ResumeViewer";
import Tooltip from "@/components/ui/Tooltip";
import { buildResumeDownloadName, downloadOrShareBlob, isIOS } from "@/utils/resume";

import { cvKindOf, usesPhoneReader } from "../cvReaderUtils";
import { fileKeyOf, isMissingFile, loadResume } from "../resumeCache";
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

/** What focus may go back to when a reader closes and its opener is gone (see ResumeSheet). */
const FOCUS_BACK = "data-cv-focus";

/**
 * The application names a file that storage no longer has (an earlier bug deleted files still in use).
 * Said quietly on the sheet, with nothing to open; the replace action sits just below it. Focusable
 * from script only: a reader that learnt it closes with focus here, not on <body>.
 */
function MissingSheet() {
  const { t } = useTranslation("admin");
  return (
    <div
      data-theme="paper"
      role="status"
      tabIndex={-1}
      {...{ [FOCUS_BACK]: "" }}
      className={`${SHEET} flex min-h-40 items-center p-6 outline-none`}
    >
      <p className="text-body text-fg-muted">{t("admin:jobPage.cv.missing")}</p>
    </div>
  );
}

/**
 * Phones, iOS and files that cannot render inline: the sheet says what the file is (from its name, so
 * a phone downloads nothing until asked) and offers the full-screen reader. A DOCX has nothing to
 * read there (it is never drawn), so its action is the download itself.
 */
function PaperPanel({
  resumePath,
  name,
  message,
  onOpen,
  onMissing,
}: {
  resumePath: string;
  name: string;
  message?: string;
  onOpen: () => void;
  onMissing: () => void;
}) {
  const { t } = useTranslation("admin");
  const kind = cvKindOf(resumePath);
  const [downloading, setDownloading] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    setDownloading(true);
    setFailed(false);
    try {
      const src = await loadResume(resumePath);
      await downloadOrShareBlob(src.blob, buildResumeDownloadName(name, fileKeyOf(resumePath), src.blob.type));
    } catch (err) {
      if (isMissingFile(err)) onMissing();
      else setFailed(true);
    } finally {
      setDownloading(false);
    }
  };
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
          {failed && (
            <p role="alert" className="text-small text-destructive">
              {t("admin:jobPage.cv.error")}
            </p>
          )}
        </div>
      </div>
      {kind === "docx" ? (
        <Button type="button" variant="secondary" size="control" onClick={() => void download()} pending={downloading} className="gap-2">
          <Icon name="download" />
          {t("admin:jobPage.cv.download")}
        </Button>
      ) : (
        <Button type="button" variant="secondary" size="control" onClick={onOpen} {...{ [FOCUS_BACK]: "" }}>
          {t("admin:jobPage.cv.read")}
        </Button>
      )}
    </div>
  );
}

/**
 * The PDF on the sheet, drawn by pdf.js (PdfSheet) so that no dark frame can show; if pdf.js cannot
 * open the file, the browser's viewer in an iframe takes over (today's behaviour): the sheet stays
 * paper-coloured until it has loaded and settled, then the PDF fades in.
 */
function InlinePdf({ resumePath, name, onOpen, onMissing }: { resumePath: string; name: string; onOpen: () => void; onMissing: () => void }) {
  const { t } = useTranslation(["admin", "common"]);
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; url: string; blob: Blob } | { kind: "fallback" } | { kind: "missing" }
  >({ kind: "loading" });
  const [engine, setEngine] = useState<"pdfjs" | "iframe">("pdfjs");
  const [loaded, setLoaded] = useState(false);
  const [shown, setShown] = useState(false);
  const [inked, setInked] = useState(false);
  const [late, setLate] = useState(false);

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
    return <PaperPanel resumePath={resumePath} name={name} message={t("admin:jobPage.cv.unavailable")} onOpen={onOpen} onMissing={onMissing} />;
  }
  const expand = (cls: string) => (
    <Button
      type="button"
      variant="quiet"
      onClick={onOpen}
      aria-label={t("admin:jobPage.cv.open")}
      {...{ [FOCUS_BACK]: "" }}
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
    </div>
  );
}

/**
 * One CV's sheet and its full-screen reader. The reader is chosen when it opens (usesPhoneReader) and
 * kept until it closes, and it lives here, above the sheet's two layouts: turning a phone sideways
 * (412 to 915px) switches the sheet to the wide one, and must neither close the open reader nor swap
 * it for the other. If the control that opened it is gone when it closes, focus goes to the one the
 * sheet shows now, never to <body>.
 */
function ResumeSheet({ resumePath, name, isWide }: { resumePath: string; name: string; isWide: boolean }) {
  const { t } = useTranslation("admin");
  const root = useRef<HTMLDivElement>(null);
  const [reader, setReader] = useState<"phone" | "wide" | null>(null);
  // A phone does not download the CV until asked, so it learns the file is gone from the reader.
  const [missing, setMissing] = useState(false);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (reader) {
      wasOpen.current = true;
      return;
    }
    if (!wasOpen.current) return;
    wasOpen.current = false;
    // After the reader's own focus return (useModalFocus), which finds nothing when its opener is gone.
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const targets = Array.from(root.current?.querySelectorAll<HTMLElement>(`[${FOCUS_BACK}]`) ?? []);
      (targets.find((el) => el.getClientRects().length > 0) ?? targets[0])?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [reader]);

  const open = () => setReader(usesPhoneReader(isWide) ? "phone" : "wide");
  const close = () => setReader(null);
  const onMissing = () => setMissing(true);
  let sheet;
  if (missing) sheet = <MissingSheet />;
  // The inline sheet on a wide screen but iOS, which gets the short sheet at any width (its WebKit has no
  // iframe fallback for a PDF pdf.js cannot open).
  else if (isWide && !isIOS()) sheet = <InlinePdf resumePath={resumePath} name={name} onOpen={open} onMissing={onMissing} />;
  else {
    const message = cvKindOf(resumePath) === "pdf" ? undefined : t("admin:jobPage.cv.unavailable");
    sheet = <PaperPanel resumePath={resumePath} name={name} message={message} onOpen={open} onMissing={onMissing} />;
  }
  return (
    <div ref={root}>
      {sheet}
      {reader === "phone" && <CvReader resumePath={resumePath} name={name} onClose={close} onNotFound={onMissing} />}
      {reader === "wide" && (
        <ResumeViewer resumePath={resumePath} candidateName={name} onClose={close} onNotFound={onMissing} />
      )}
    </div>
  );
}

/**
 * The CV as paper. Wide screens render the PDF inline on a light sheet, above the fold, with a square
 * expand button in the margin; phones (and iOS, which cannot render PDFs in an iframe) get a short sheet
 * that opens the full-screen reader, so a phone downloads the CV only when asked. "Read full screen"
 * opens the phone reader (CvReader) on a phone or any touch device, the ResumeViewer otherwise.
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
  return <ResumeSheet key={resumePath} resumePath={resumePath} name={name} isWide={isWide} />;
}
