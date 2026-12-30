/** Widths of the bars, so the rows read as text and not as a pattern. */
const WIDTHS = ["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-1/3", "w-3/5", "w-1/2"];

/**
 * What a stage shows until its grid mounts: a header strip and hairline rows at
 * the grid's own heights, so the real one lands on the same lines. It holds
 * still, and stands in for the grid without JavaScript.
 */
export function GridPlaceholder({ rows = 7 }: { rows?: number }) {
  return (
    <div
      aria-hidden
      className="h-full overflow-hidden"
      data-grid-placeholder=""
    >
      <div className="flex h-13 items-center border-b border-rule bg-surface px-4">
        <span className="h-2 w-16 rounded-pill bg-surface-hover" />
      </div>
      {Array.from({ length: rows }, (_, index) => (
        <div
          className="flex h-12 items-center border-b border-rule px-4"
          key={index}
        >
          <span
            className={`h-2 rounded-pill bg-surface-hover ${WIDTHS[index % WIDTHS.length]}`}
          />
        </div>
      ))}
    </div>
  );
}
