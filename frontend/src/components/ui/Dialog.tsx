import { createContext, useContext, useRef, type ReactNode } from "react";

import * as RadixDialog from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";

type Size = "sm" | "md" | "lg";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Footer slot — typically action buttons. */
  footer?: ReactNode;
  size?: Size;
  /**
   * "top": on a phone the dialog hangs from the top of the screen instead of its middle, so a
   * dialog whose height follows its content (a search's results) keeps its field in place as the
   * content comes and goes. Centred from `sm` up either way.
   */
  placement?: "center" | "top";
  /**
   * When `true`, clicks on the overlay (or interactions outside the content)
   * will NOT close the dialog. Useful when a child opens its own confirm
   * dialog in a separate portal — Radix would otherwise treat that confirm
   * click as an outside click on the parent and dismiss it. Escape and the
   * close button still work.
   */
  preventOutsideClose?: boolean;
  /**
   * When set, the `title` is rendered as `sr-only` (accessibility only) and
   * this node is shown as the visible header content instead. Use to replace
   * the default large title with a custom layout (e.g. a small eyebrow label).
   * Pass `null` to suppress the visible header entirely while keeping the
   * title accessible.
   */
  headerContent?: ReactNode;
  /**
   * Keep the footer's actions in view while a long body scrolls under them (a dialog whose
   * content can outgrow the screen, such as an email preview).
   */
  stickyFooter?: boolean;
  /**
   * Where focus lands on open. "field" (default): the first field, so typing can start at once.
   * "dialog": the dialog itself, announced by its title. Use it when the first field is an
   * inline, borderless one (the job dialogs' big title): focus there showed only a caret, and
   * the first key edited the title.
   */
  initialFocus?: "field" | "dialog";
  /**
   * Where focus goes on close when the control that opened the dialog is gone (an action that
   * removed it): without this it falls to <body>.
   */
  restoreFocusTo?: () => HTMLElement | null;
}

// What a dialog's opening focus lands on: its first field, so typing can start at once.
const FIRST_FIELD = 'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])';

/**
 * The control to return focus to on close: the one that had focus when the dialog opened. An
 * item of a dropdown menu goes away with the menu, so it stands for the menu's trigger
 * (`aria-controls` names the open menu).
 */
function openerOf(active: Element | null): HTMLElement | null {
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menu = active.closest('[role="menu"]');
  if (menu?.id) {
    const trigger = document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`);
    if (trigger) return trigger;
  }
  return active;
}

// True inside a dialog's content: a dialog opened from another (a confirmation over a card)
// stacks above it, overlay included, so the one underneath dims instead of reading as the
// same surface. Context passes through the portal.
const InDialog = createContext(false);

const sizeCls: Record<Size, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
};

/**
 * Centered modal built on Radix Dialog. Inherits `dir="rtl"` from `<html>`,
 * traps focus, and closes on Escape / overlay click. Used for both the
 * `<ConfirmDialog>` and entity detail modals in the per-page polish PRs.
 */
export default function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = "md",
  placement = "center",
  preventOutsideClose = false,
  headerContent,
  stickyFooter = false,
  initialFocus = "field",
  restoreFocusTo,
}: DialogProps) {
  const { t } = useTranslation(['common', 'http']);
  const isStacked = useContext(InDialog);
  const contentRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className={`fixed inset-0 ${isStacked ? "z-[55] bg-black/50" : "z-40 bg-black/70"} backdrop-blur-(--overlay-blur)`} />
        <RadixDialog.Content
          ref={contentRef}
          // Radix's own open focus goes to the first focusable child, which in a
          // detail modal is often a destructive button (delete): it reads as urgency
          // and shows the red focus ring at once. So the default is prevented, and
          // focus goes to the first field, or else to the dialog itself, which a
          // screen reader announces by its title. Preventing it without moving focus
          // (as this did before) left focus on the opener outside the dialog, so Tab
          // walked the page under the overlay.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            openerRef.current = openerOf(document.activeElement);
            const content = contentRef.current;
            const field = initialFocus === "field" ? content?.querySelector<HTMLElement>(FIRST_FIELD) : null;
            field?.focus();
            // A field that can't take focus (display:none, a visually hidden file input)
            // leaves it where it was: fall back to the dialog itself.
            if (!field || document.activeElement !== field) content?.focus();
          }}
          // Radix returns focus to whatever had it at open, which is gone when that
          // was a menu item (body then gets it). Return it to the opener instead.
          onCloseAutoFocus={(e) => {
            const opener = openerRef.current;
            openerRef.current = null;
            const target = opener?.isConnected ? opener : restoreFocusTo?.();
            if (target) {
              e.preventDefault();
              target.focus();
            }
          }}
          // When no `description` is provided we render no Radix Description
          // node; tell Radix that's intentional so it stops warning about a
          // missing `aria-describedby`.
          {...(description ? {} : { "aria-describedby": undefined })}
          onPointerDownOutside={
            preventOutsideClose ? (e) => e.preventDefault() : undefined
          }
          onInteractOutside={
            preventOutsideClose ? (e) => e.preventDefault() : undefined
          }
          className={[
            `fixed left-1/2 ${isStacked ? "z-[56]" : "z-50"} w-[calc(100vw-1.5rem)] -translate-x-1/2 sm:w-[calc(100vw-2rem)]`,
            placement === "top" ? "top-3 sm:top-1/2 sm:-translate-y-1/2" : "top-1/2 -translate-y-1/2",
            "rounded-container border border-(--dialog-border) bg-surface-raised p-4 text-(--dialog-text) shadow-(--shadow-container) sm:p-6",
            "max-h-[calc(100vh-1.5rem)] overflow-y-auto sm:max-h-[calc(100vh-2rem)]",
            // Focused itself only to start inside (above): a container, so no ring.
            "outline-none",
            sizeCls[size],
          ].join(" ")}
        >
          <InDialog.Provider value>
            <div className="flex items-start justify-between gap-4">
              {headerContent !== undefined ? (
                <>
                  <RadixDialog.Title className="sr-only">{title}</RadixDialog.Title>
                  {description && (
                    <RadixDialog.Description className="sr-only">{description}</RadixDialog.Description>
                  )}
                  <div className="min-w-0 grow">{headerContent}</div>
                </>
              ) : (
                <div className="min-w-0">
                  <RadixDialog.Title className="text-lg font-semibold text-(--dialog-title) sm:text-xl">
                    {title}
                  </RadixDialog.Title>
                  {description && (
                    <RadixDialog.Description className="mt-1 text-sm text-(--dialog-description)">
                      {description}
                    </RadixDialog.Description>
                  )}
                </div>
              )}
              <RadixDialog.Close
                aria-label={t("common:close")}
                className="shrink-0 rounded-sm p-1 text-(--dialog-close) transition hover:bg-(--dialog-close-wash) hover:text-(--dialog-close-hover) focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-(--dialog-close-ring)"
              >
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="currentColor" className="size-4" aria-hidden="true">
                  <path d="M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94 5.28 4.22Z" />
                </svg>
              </RadixDialog.Close>
            </div>
            {children && <div className="mt-4">{children}</div>}
            {footer && (
              <div
                className={[
                  "mt-6 flex flex-wrap items-center justify-center gap-2 *:flex-1 *:whitespace-nowrap",
                  // Pinned to the dialog's bottom edge (its padding is the scroll container's, so the
                  // offset and margins undo it), on the dialog's own surface.
                  stickyFooter
                    ? "sticky -bottom-4 -mx-4 -mb-4 border-t border-line bg-surface-raised px-4 pt-3 pb-4 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6"
                    : "",
                ].join(" ")}
              >
                {footer}
              </div>
            )}
          </InDialog.Provider>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
