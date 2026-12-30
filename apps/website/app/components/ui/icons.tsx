import type { SVGProps } from "react";

/**
 * The site's few functional glyphs. All are decorative to assistive tech: the
 * control around them carries the name. Not for ornament above headings.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** Rendered width and height in px. */
  size?: number;
};

function Stroke({
  size = 20,
  children,
  ...rest
}: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      focusable="false"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      viewBox="0 0 20 20"
      width={size}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function Chevron({
  direction = "right",
  ...rest
}: IconProps & { direction?: "right" | "down" }) {
  return (
    <Stroke {...rest}>
      <path d={direction === "right" ? "M8 5l5 5-5 5" : "M5 8l5 5 5-5"} />
    </Stroke>
  );
}

export function Arrow({
  direction = "right",
  ...rest
}: IconProps & { direction?: "right" | "down" }) {
  return (
    <Stroke {...rest}>
      <path
        d={
          direction === "right"
            ? "M4 10h12M11 5l5 5-5 5"
            : "M10 4v12M5 11l5 5 5-5"
        }
      />
    </Stroke>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <rect height="9.5" rx="2" width="9.5" x="7" y="7" />
      <path d="M13 4.5A1.5 1.5 0 0011.5 3.5H5A1.5 1.5 0 003.5 5v6.5A1.5 1.5 0 004.5 13" />
    </Stroke>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M4 10.5l4 4 8-9" />
    </Stroke>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M3 5.5h14M3 10h14M3 14.5h14" />
    </Stroke>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <path d="M5 5l10 10M15 5L5 15" />
    </Stroke>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Stroke {...props}>
      <circle cx="9" cy="9" r="5.5" />
      <path d="M13.2 13.2L17 17" />
    </Stroke>
  );
}

export function GitHubIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="currentColor"
      focusable="false"
      height={size}
      viewBox="0 0 16 16"
      width={size}
      {...rest}
    >
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}
