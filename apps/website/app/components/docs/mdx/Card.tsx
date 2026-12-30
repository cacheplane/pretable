import Link from "next/link";
import { Children, isValidElement, type ReactNode } from "react";

/**
 * `cols` defaults to a layout that leaves no card alone on a row. Docs pages
 * always get the default: the MDX compiler drops `cols={3}` because it is a
 * JavaScript expression.
 */
export function CardGroup({
  cols,
  children,
}: {
  cols?: 1 | 2 | 3;
  children: ReactNode;
}) {
  const grid = { 1: "grid-cols-1", 2: "md:grid-cols-2", 3: "md:grid-cols-3" }[
    cols ?? (Children.count(children) % 3 === 0 ? 3 : 2)
  ];
  return (
    <div className={`my-6 grid grid-cols-1 gap-card-gap ${grid}`}>
      {children}
    </div>
  );
}

/**
 * `<Card>` is used block-style in MDX — its body on its own line(s), e.g.
 *
 *   <Card title="…" href="…">
 *     Some description.
 *   </Card>
 *
 * Written that way, remark parses the body as flow content and wraps it in
 * its own paragraph node, so `children` here arrives as a single `<p>`
 * element rather than raw text. That `<p>` would pick up prose margins and
 * size, and is not valid inside the `<span>` below. Unwrap it.
 */
function unwrapSoleParagraph(children: ReactNode): ReactNode {
  const kids = Children.toArray(children);
  if (kids.length === 1 && isValidElement(kids[0]) && kids[0].type === "p") {
    return (kids[0] as React.ReactElement<{ children?: ReactNode }>).props
      .children;
  }
  return children;
}

export function Card({
  title,
  href,
  children,
}: {
  title: string;
  href: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="docs-card block min-w-0 rounded-docs-card bg-surface p-6 text-ink transition-colors duration-150 hover:bg-surface-hover"
    >
      <span className="block text-[18px] leading-[1.4] font-semibold">
        {title}
      </span>
      <span className="mt-1 block text-ui text-muted">
        {unwrapSoleParagraph(children)}
      </span>
    </Link>
  );
}
