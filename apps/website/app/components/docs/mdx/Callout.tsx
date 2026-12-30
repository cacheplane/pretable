import type { ReactNode } from "react";

export type CalloutType = "note" | "tip" | "warning" | "info" | "check";

const TITLES: Record<CalloutType, string> = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
  info: "Info",
  check: "Check",
};

/** Colours per type are in docs-content.css, keyed on `data-callout`. */
export function Callout({
  type = "note",
  children,
}: {
  type?: CalloutType;
  children: ReactNode;
}) {
  return (
    <aside className="docs-callout" data-callout={type} role="note">
      <p className="docs-callout-title">{TITLES[type]}</p>
      {children}
    </aside>
  );
}
