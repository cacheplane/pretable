import type { ReactNode } from "react";

interface HeadingProps {
  id?: string;
  children?: ReactNode;
}

/**
 * The heading's own text is the link to it. The `#` that appears on hover and
 * focus is generated content with empty alternative text, so the heading and
 * the link are both named by the heading alone.
 */
function anchored(Tag: "h2" | "h3" | "h4") {
  return function Heading({ id, children }: HeadingProps) {
    return (
      <Tag id={id}>
        {id ? (
          <a className="docs-anchor" href={`#${id}`}>
            {children}
          </a>
        ) : (
          children
        )}
      </Tag>
    );
  };
}

export const H2 = anchored("h2");
export const H3 = anchored("h3");
export const H4 = anchored("h4");
