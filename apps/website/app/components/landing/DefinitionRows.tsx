import type { ReactNode } from "react";

export interface DefinitionRow {
  title: string;
  detail: ReactNode;
}

/** Hairline rows: a heading on the left, its explanation on the right. */
export function DefinitionRows({ rows }: { rows: readonly DefinitionRow[] }) {
  return (
    <div className="border-b border-rule">
      {rows.map(({ title, detail }) => (
        <div
          className="grid gap-x-8 gap-y-3 border-t border-rule py-8 lg:grid-cols-2"
          key={title}
        >
          <h3 className="max-w-[24ch] text-card-title">{title}</h3>
          <div className="max-w-[60ch] text-pretty text-secondary">
            {detail}
          </div>
        </div>
      ))}
    </div>
  );
}
