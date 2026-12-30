export interface PlaybackButtonProps {
  paused: boolean;
  onToggle: () => void;
  /** What it stops and starts: "market" reads "Pause market". */
  subject: string;
  className?: string;
}

/** Pause and resume for a demo that moves by itself. 44px, 16px glyph. */
export function PlaybackButton({
  paused,
  onToggle,
  subject,
  className = "",
}: PlaybackButtonProps) {
  return (
    <button
      aria-label={`${paused ? "Resume" : "Pause"} ${subject}`}
      className={`inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink transition-colors duration-150 hover:bg-surface-hover ${className}`}
      onClick={onToggle}
      type="button"
    >
      <svg
        aria-hidden="true"
        fill="currentColor"
        height="16"
        viewBox="0 0 16 16"
        width="16"
      >
        <path d={paused ? "M5 3l8 5-8 5z" : "M4 3h3v10H4zM9 3h3v10H9z"} />
      </svg>
    </button>
  );
}
