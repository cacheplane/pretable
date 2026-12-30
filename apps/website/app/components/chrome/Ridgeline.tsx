/**
 * The Cascade ridgeline above the footer, in surface greys. The two chairs on
 * the lift are the only accent. Scales with the window, and crops to the middle
 * peaks on phones, where the full range would be a sliver. Decoration, so
 * assistive technology skips it.
 */
export function Ridgeline() {
  return (
    <svg
      aria-hidden="true"
      className="block h-auto min-h-24 w-full"
      focusable="false"
      preserveAspectRatio="xMidYMax slice"
      viewBox="0 14 1240 136"
    >
      <polygon
        className="fill-surface"
        points="0,180 0,110 140,55 260,90 380,30 520,80 680,20 830,75 1000,40 1160,80 1240,55 1240,180"
      />
      <polygon
        className="fill-surface-hover"
        points="0,180 0,140 110,90 230,120 360,75 490,115 640,65 800,110 960,80 1120,115 1240,90 1240,180"
      />
      <g className="stroke-rule-strong" fill="none" strokeWidth="1">
        <path d="M100 65L1140 48" />
        <path d="M320 61.4V88M640 56.2V65M960 51V80" />
        <path d="M420 59.8V65M784 53.8V59" />
      </g>
      <g className="fill-accent">
        <rect height="6" rx="1" width="8" x="416" y="65" />
        <rect height="6" rx="1" width="8" x="780" y="59" />
      </g>
    </svg>
  );
}
