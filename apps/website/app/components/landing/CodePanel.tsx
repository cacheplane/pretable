import type { ReactNode } from "react";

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

/**
 * Text beside a tall code sample. From 1024px the text stays in view while the
 * code scrolls past, and from 1280px an 80-column line fits the panel.
 */
export function CodeSplit({
  title,
  html,
  children,
}: CodePanelProps & { children: ReactNode }) {
  return (
    <div className="grid gap-12 lg:grid-cols-[2fr_3fr] xl:grid-cols-[minmax(0,1fr)_696px]">
      <div className="lg:sticky lg:top-[calc(var(--header-h)+24px)] lg:self-start lg:py-6">
        {children}
      </div>
      <CodePanel html={html} title={title} />
    </div>
  );
}
