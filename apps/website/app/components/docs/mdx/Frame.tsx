import type { ReactNode } from "react";

export function Frame({
  caption,
  children,
}: {
  caption?: string;
  children: ReactNode;
}) {
  return (
    <figure className="my-6 rounded-docs-card bg-surface p-2">
      <div className="overflow-hidden rounded-menu border border-rule bg-page">
        {children}
      </div>
      {caption && (
        <figcaption className="px-4 pt-3 pb-2 text-center text-caption text-muted">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
