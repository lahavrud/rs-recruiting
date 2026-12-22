import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";

import ResumeButton from "@/components/ui/ResumeViewer";
import { fetchResumeBlob } from "@/services/adminCandidates";
import { isIOS, isInlinePreviewable } from "@/utils/resume";

const SHEET = "bg-canvas text-ink shadow-[0_24px_50px_-18px_rgba(0,0,0,0.7)]";
const READ_BTN =
  "inline-flex h-10 items-center rounded-sm bg-ink/8 px-4 text-[15px] font-medium text-ink outline-offset-2 transition-colors hover:bg-ink/14";

/** Phones and files that cannot render inline: the sheet shows the summary and a full-screen reader. */
function PaperPanel({
  resumePath,
  name,
  summary,
  message,
}: {
  resumePath: string;
  name: string;
  summary: string | null;
  message?: string;
}) {
  const { t } = useTranslation("admin");
  return (
    <div className={`${SHEET} flex min-h-48 flex-col items-start justify-center gap-4 p-6`}>
      <p className="text-[17px] font-medium">{name}</p>
      {(summary || message) && <p className="text-[15px] text-ink-2">{message ?? summary}</p>}
      <ResumeButton resumePath={resumePath} candidateName={name} label={t("admin:jobPage.cv.read")} className={READ_BTN} />
    </div>
  );
}

function InlinePdf({ resumePath, name, summary }: { resumePath: string; name: string; summary: string | null }) {
  const { t } = useTranslation("admin");
  const fileKey = resumePath.split("/").pop() ?? resumePath;
  const [state, setState] = useState<{ kind: "loading" } | { kind: "ready"; url: string } | { kind: "fallback" }>({
    kind: "loading",
  });

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    fetchResumeBlob(fileKey)
      .then((blob) => {
        if (cancelled) return;
        if (!isInlinePreviewable(blob.type, fileKey)) {
          setState({ kind: "fallback" });
          return;
        }
        url = URL.createObjectURL(blob);
        setState({ kind: "ready", url });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: "fallback" });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fileKey]);

  if (state.kind === "fallback") {
    return <PaperPanel resumePath={resumePath} name={name} summary={summary} message={t("admin:jobPage.cv.unavailable")} />;
  }
  return (
    <div className={`${SHEET} h-[78vh] min-h-[560px] w-full`}>
      {state.kind === "ready" ? (
        <iframe
          src={`${state.url}#toolbar=0&navpanes=0&view=FitH`}
          title={t("admin:jobPage.cv.iframeTitle", { name })}
          className="size-full border-0"
        />
      ) : (
        <div role="status" aria-label={t("admin:jobPage.cv.loading")} className="size-full animate-pulse bg-subtle" />
      )}
    </div>
  );
}

/**
 * The CV as paper. Wide screens render the PDF inline on a light sheet, above
 * the fold; phones (and iOS, which cannot render PDFs in an iframe) get the
 * sheet with the summary and the full-screen reader.
 */
export default function ResumePaper({
  resumePath,
  name,
  summary,
  isWide,
}: {
  resumePath: string | null;
  name: string;
  summary: string | null;
  isWide: boolean;
}) {
  const { t } = useTranslation("admin");
  if (!resumePath) {
    return (
      <div className={SHEET}>
        <p className="p-6 text-[15px] text-ink-2">{t("admin:jobPage.cv.none")}</p>
      </div>
    );
  }
  if (!isWide || isIOS()) return <PaperPanel resumePath={resumePath} name={name} summary={summary} />;
  return (
    <div className="relative">
      <div className="absolute end-3 top-3 z-10">
        <ResumeButton
          resumePath={resumePath}
          candidateName={name}
          label={t("admin:jobPage.cv.open")}
          className="inline-flex h-9 items-center rounded-sm bg-ink/8 px-3 text-[14px] text-ink transition-colors hover:bg-ink/14"
        />
      </div>
      <InlinePdf key={resumePath} resumePath={resumePath} name={name} summary={summary} />
    </div>
  );
}
