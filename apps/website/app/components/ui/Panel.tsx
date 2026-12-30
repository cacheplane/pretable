import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

import { cx } from "./cx";

export interface PanelProps extends HTMLAttributes<HTMLDivElement> {
  /** Controls above the stage, inside the frame. Wraps on narrow screens. */
  toolbar?: ReactNode;
}

/** The surface frame around a live demo. Holds a DemoStage. */
export function Panel({ toolbar, className, children, ...rest }: PanelProps) {
  return (
    <div
      className={cx("min-w-0 rounded-card bg-surface p-2 md:p-3", className)}
      {...rest}
    >
      {toolbar ? (
        <div
          className="flex min-h-11 flex-wrap items-center gap-2 px-2 pb-2 md:px-3 md:pb-3"
          data-panel-toolbar=""
        >
          {toolbar}
        </div>
      ) : null}
      {children}
    </div>
  );
}

export interface DemoStageProps extends HTMLAttributes<HTMLDivElement> {
  /**
   * Fixed heights in px, so a grid that mounts late moves nothing. `md` starts
   * at 768px, `lg` at 1024px; each falls back to the size below it.
   */
  height: { base: number; md?: number; lg?: number };
}

/** The white stage a live grid sits on. Clips to its 16px radius. */
export function DemoStage({
  height,
  className,
  style,
  ...rest
}: DemoStageProps) {
  const md = height.md ?? height.base;
  const vars = {
    "--stage-h": `${height.base}px`,
    "--stage-h-md": `${md}px`,
    "--stage-h-lg": `${height.lg ?? md}px`,
  } as CSSProperties;
  return (
    <div
      className={cx(
        "relative h-(--stage-h) min-w-0 overflow-hidden rounded-code border border-rule bg-page md:h-(--stage-h-md) lg:h-(--stage-h-lg)",
        className,
      )}
      data-demo-stage=""
      style={{ ...vars, ...style }}
      {...rest}
    />
  );
}
