import type { ComponentProps } from "react";

/** The start of a CSS custom property name: `--pretable`. */
const PROPERTY_START = /(--[a-z]+)/;

/**
 * Keeps the leading `--` of a custom property with its first word. A line may
 * break after any hyphen, and in a narrow column that strands `--` on its own.
 * Fenced code arrives here too, as elements rather than a string, and passes
 * through.
 */
export function InlineCode({ children, ...rest }: ComponentProps<"code">) {
  return (
    <code {...rest}>
      {typeof children === "string"
        ? children.split(PROPERTY_START).map((part, i) =>
            PROPERTY_START.test(part) ? (
              <span className="whitespace-nowrap" key={i}>
                {part}
              </span>
            ) : (
              part
            ),
          )
        : children}
    </code>
  );
}
