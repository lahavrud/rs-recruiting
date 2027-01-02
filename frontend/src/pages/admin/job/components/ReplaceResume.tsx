import { useRef } from "react";

import { useTranslation } from "react-i18next";

import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { useToast } from "@/hooks/useToast";
import type { ApplicationWithDetails } from "@/types/candidates";
import { RESUME_ACCEPT } from "@/utils/resume";

import { useAnnounce } from "../announce";
import { useReplaceResume } from "../useReplaceResume";

/**
 * A quiet action under the CV: the admin picks a file the candidate sent
 * (by mail or WhatsApp, when the one they applied with was broken) and it
 * replaces the CV on this application. The sheet above reloads with it. A
 * refused file is said in one line under the action.
 */
export default function ReplaceResume({
  app,
  hasResume,
  onReplaced,
  rowName,
}: {
  app: ApplicationWithDetails;
  hasResume: boolean;
  onReplaced: (app: ApplicationWithDetails) => void;
  /** Where several show at once (one person's applications), what tells this one apart: the job. */
  rowName?: string;
}) {
  const { t } = useTranslation(["admin", "common"]);
  const toast = useToast();
  const announce = useAnnounce();
  const input = useRef<HTMLInputElement>(null);
  const { replace, pending, errorKey } = useReplaceResume(app.id, onReplaced);
  const label = hasResume ? t("admin:jobPage.cvReplace.replace") : t("admin:jobPage.cvReplace.upload");

  async function onPick(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    if (await replace(file)) {
      const done = t("admin:jobPage.cvReplace.done");
      toast.success(done);
      announce(done);
    }
  }

  // `relative` anchors the sr-only input (absolute) here. Without a positioned ancestor it is
  // placed against the page, past <main>'s scroll box, and stretched the document: on a long
  // person page the whole shell, header included, scrolled away under <main>.
  return (
    <div className="relative mt-2 -mx-3">
      <input
        ref={input}
        type="file"
        accept={RESUME_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
      <Button
        type="button"
        // The visible text first, then the row's name (label in name).
        aria-label={rowName ? t("common:labelFor", { label, name: rowName }) : undefined}
        variant="quiet"
        size="control-sm"
        pending={pending}
        className="gap-2"
        onClick={() => input.current?.click()}
      >
        <Icon name="upload" />
        {label}
      </Button>
      {errorKey && (
        <p role="alert" className="px-3 pt-1 text-small text-fg">
          {t(`admin:jobPage.cvReplace.errors.${errorKey}`)}
        </p>
      )}
    </div>
  );
}
