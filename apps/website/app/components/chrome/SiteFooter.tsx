import Link from "next/link";

import { FOOTER_LINE } from "../../../lib/positioning";
import { Container } from "../ui/Container";
import { Logo } from "../ui/Logo";
import { SmartLink } from "../ui/SmartLink";
import { Ridgeline } from "./Ridgeline";
import { FOOTER_COLUMNS, GITHUB_URL, NPM_URL } from "./site-links";

const LINK =
  "inline-flex min-h-11 min-w-11 items-center rounded-input text-ui text-muted no-underline underline-offset-[3px] hover:text-ink hover:underline lg:min-h-9";

export function SiteFooter() {
  return (
    <footer>
      <Ridgeline />
      <div className="border-t border-rule">
        <Container className="pt-12 pb-8 lg:pt-16">
          <div className="grid gap-10 lg:grid-cols-[1.4fr_3fr] lg:gap-16">
            <div>
              <Link
                className="inline-flex h-11 items-center rounded-input text-ink no-underline lg:h-9"
                href="/"
              >
                <Logo />
              </Link>
              <p className="mt-1 text-ui text-muted">{FOOTER_LINE}</p>
              <ul className="mt-2 flex gap-5">
                <li>
                  <a className={LINK} href={GITHUB_URL}>
                    GitHub
                  </a>
                </li>
                <li>
                  <a className={LINK} href={NPM_URL}>
                    npm
                  </a>
                </li>
              </ul>
            </div>
            <nav
              aria-label="Footer"
              className="grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-4"
            >
              {FOOTER_COLUMNS.map(({ title, links }) => (
                <div key={title}>
                  <h2 className="flex min-h-9 items-center text-ui font-semibold tracking-normal">
                    {title}
                  </h2>
                  <ul>
                    {links.map(({ label, href }) => (
                      <li key={label}>
                        <SmartLink className={LINK} href={href}>
                          {label}
                        </SmartLink>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </nav>
          </div>
          <div className="mt-10 flex flex-col gap-x-6 gap-y-1 border-t border-rule pt-4 text-caption text-muted md:flex-row md:items-center">
            <a
              className="inline-flex min-h-11 items-center rounded-input text-muted no-underline underline-offset-[3px] hover:text-ink hover:underline"
              href="https://liveloveapp.com"
            >
              Built by LiveLoveApp · Brian Love
            </a>
            <a
              className="inline-flex min-h-11 items-center rounded-input text-muted no-underline underline-offset-[3px] hover:text-ink hover:underline"
              href={`${GITHUB_URL}/blob/main/LICENSE`}
            >
              MIT licensed
            </a>
            <p className="flex min-h-11 items-center md:ml-auto">
              Built in Bend, OR.
            </p>
          </div>
        </Container>
      </div>
    </footer>
  );
}
