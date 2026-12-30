import Link from "next/link";
import type { AnchorHTMLAttributes } from "react";

export type SmartLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
};

/** Next's Link for site paths, a plain anchor for hashes and other origins. */
export function SmartLink({ href, ...rest }: SmartLinkProps) {
  return href.startsWith("/") ? (
    <Link href={href} {...rest} />
  ) : (
    <a href={href} {...rest} />
  );
}
