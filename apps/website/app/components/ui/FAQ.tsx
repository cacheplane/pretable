import type { ReactNode } from "react";

import { cx } from "./cx";
import { Chevron } from "./icons";

export interface FAQItem {
  question: string;
  answer: ReactNode;
}

export interface FAQProps {
  items: readonly FAQItem[];
  className?: string;
}

/** Questions as native disclosures. Works without JavaScript. */
export function FAQ({ items, className }: FAQProps) {
  return (
    <div className={cx("grid gap-3", className)}>
      {items.map(({ question, answer }) => (
        <details className="group rounded-code bg-surface" key={question}>
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-code px-5 py-4 text-[17px] leading-snug font-semibold group-open:rounded-b-none hover:bg-surface-hover md:px-6 md:py-5 [&::-webkit-details-marker]:hidden">
            {question}
            <Chevron
              className="shrink-0 text-muted transition-transform duration-150 group-open:rotate-180"
              direction="down"
            />
          </summary>
          <div className="max-w-[68ch] px-5 pt-1 pb-5 text-body text-secondary md:px-6 md:pb-6">
            {answer}
          </div>
        </details>
      ))}
    </div>
  );
}
