import { cx } from "./cx";
import { Chevron } from "./icons";
import { SmartLink, type SmartLinkProps } from "./SmartLink";

/** A standalone accent link with a trailing chevron and a 44px hit area. */
export function TextLink({ className, children, ...rest }: SmartLinkProps) {
  return (
    <SmartLink
      className={cx(
        "inline-flex min-h-11 items-center gap-1 rounded-input text-ui font-semibold text-accent-strong no-underline underline-offset-[3px] hover:text-accent-strong-hover hover:underline",
        className,
      )}
      {...rest}
    >
      {children}
      <Chevron className="shrink-0" size={16} />
    </SmartLink>
  );
}
