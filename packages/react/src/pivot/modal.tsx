import { createElement, useLayoutEffect, useRef, type ReactNode } from "react";

// The native modal supplies the inert background and focus trap. The explicit
// key handlers also cover non-modal dialog implementations.
export function Modal({
  name,
  dismiss,
  drawer,
  restoreFocus,
  excel,
  children,
}: {
  name: string;
  dismiss: () => void;
  drawer?: boolean;
  restoreFocus?: () => void;
  excel?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    if (!restoreFocus || !dialog.contains(dialog.ownerDocument.activeElement))
      dialog.querySelector("button")?.focus();
    return () => {
      const ownsFocus = dialog.contains(dialog.ownerDocument.activeElement);
      dialog.close?.();
      if (ownsFocus) restoreFocus?.();
    };
  }, [restoreFocus]);
  return (
    <dialog
      ref={ref}
      data-pretable-excel={excel ? "" : undefined}
      aria-label={name}
      aria-modal="true"
      data-pretable-pivot={excel ? undefined : drawer ? "drawer" : "details"}
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && drawer) dismiss();
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          event.preventDefault();
          dismiss();
        }
        if (event.key === "Tab") {
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            'button:enabled,input:enabled,select:enabled,[tabindex="0"]',
          );
          const last = controls.length - 1;
          if (event.target === controls[event.shiftKey ? 0 : last]) {
            event.preventDefault();
            controls[event.shiftKey ? last : 0]?.focus();
          }
        }
      }}
    >
      {children}
    </dialog>
  );
}
