import { Suspense, useState } from "react";

import { useTranslation } from "react-i18next";

import Icon from "@/components/ui/Icon";
import { interactive } from "@/design/interactive";
import { lazyWithRetry } from "@/utils/lazyWithRetry";

const CandidateSearchDialog = lazyWithRetry(() => import("./CandidateSearchDialog"));

/**
 * Opens the person search from anywhere in the admin. `nav`: a sidebar row (icon only when
 * the sidebar is collapsed); `icon`: the phone's top-bar button. Each owns its dialog.
 */
export default function CandidateSearchTrigger({
  variant,
  isCollapsed = false,
  onOpen,
}: {
  variant: "nav" | "icon";
  isCollapsed?: boolean;
  /** Before the dialog opens (the phone's drawer closes itself). */
  onOpen?: () => void;
}) {
  const { t } = useTranslation("nav");
  const [isOpen, setOpen] = useState(false);
  const label = t("nav:searchCandidates");
  const open = () => {
    onOpen?.();
    setOpen(true);
  };

  return (
    <>
      {variant === "nav" ? (
        <button
          type="button"
          onClick={open}
          aria-label={label}
          aria-haspopup="dialog"
          className={`${interactive.item} flex h-10 w-full items-center gap-3 rounded-sm px-3 text-body text-fg-muted ${
            isCollapsed ? "md:justify-center md:px-0" : ""
          }`}
        >
          <Icon name="search" />
          <span className={isCollapsed ? "md:hidden" : ""}>{label}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={open}
          aria-label={label}
          aria-haspopup="dialog"
          className={`${interactive.icon} flex size-10 items-center justify-center rounded-sm`}
        >
          <Icon name="search" />
        </button>
      )}
      {isOpen && (
        <Suspense fallback={null}>
          <CandidateSearchDialog onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
