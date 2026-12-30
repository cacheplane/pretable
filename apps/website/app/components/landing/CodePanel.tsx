export interface CodePanelProps {
  /** Names the panel, for example a file name. */
  title: string;
  /** Highlighted by `loadSample`. */
  html: string;
}

/** A code sample on ink. Long lines scroll inside the panel. */
export function CodePanel({ title, html }: CodePanelProps) {
  return (
    <figure className="landing-code min-w-0 overflow-hidden rounded-code bg-code-bg text-code-fg">
      <figcaption className="px-5 pt-4 font-mono text-code md:px-6">
        {title}
      </figcaption>
      <div
        aria-label={`${title}, code`}
        className="overflow-x-auto px-5 pt-3 pb-5 font-mono text-code md:px-6 md:pb-6"
        dangerouslySetInnerHTML={{ __html: html }}
        role="region"
        tabIndex={0}
      />
    </figure>
  );
}
