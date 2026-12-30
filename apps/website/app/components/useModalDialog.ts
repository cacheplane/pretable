"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled])';

/**
 * Modal behaviour for the site menu, the docs drawer and the search dialog:
 * focus moves in and stays in, the page behind is inert and does not scroll,
 * Escape closes, and focus goes back where it came from. The dialog must be
 * portaled to <body>.
 */
export function useModalDialog({
  open,
  onClose,
  dialogRef,
  returnFocusRef,
}: {
  open: boolean;
  /** Must be stable, or the dialog is set up again on every render. */
  onClose: () => void;
  dialogRef: RefObject<HTMLElement | null>;
  /**
   * The control that opens the dialog. Safari does not focus a clicked button,
   * so without this the return target there would be <body>.
   */
  returnFocusRef?: RefObject<HTMLElement | null>;
}): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const previous =
      returnFocusRef?.current ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null);
    const background = [...document.body.children].filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && !el.contains(dialog) && !el.inert,
    );
    for (const el of background) el.inert = true;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    dialog
      .querySelector<HTMLElement>("[data-autofocus]")
      ?.focus({ preventScroll: true });

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // This one cancels the input method's composition, not the dialog.
        if (event.isComposing) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const edge = event.shiftKey ? items[0] : items.at(-1);
      const inside = dialog.contains(document.activeElement);
      if (inside && document.activeElement !== edge) return;
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0])?.focus();
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      for (const el of background) el.inert = false;
      previous?.focus({ preventScroll: true });
    };
  }, [open, onClose, dialogRef, returnFocusRef]);
}
