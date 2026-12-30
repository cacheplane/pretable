import { Chevron } from "../ui/icons";
import { CopyPageButton } from "./CopyPageButton";
import { DocsBreadcrumb } from "./DocsBreadcrumb";

export function DocsPageHeader({
  title,
  description,
  path,
}: {
  title: string;
  description: string;
  path: string;
}) {
  return (
    <header className="mb-10">
      {/* Below 1024px the docs toolbar says where the page is. */}
      <div className="hidden lg:block">
        <DocsBreadcrumb path={path} title={title} />
      </div>
      <h1 className="docs-title lg:mt-5">{title}</h1>
      <p className="mt-4 max-w-(--docs-measure) text-[17px] leading-[1.55] text-pretty text-secondary">
        {description}
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2">
        <CopyPageButton path={path} />
        {/* Not next/link: the .md route is a file, and Link would prefetch it. */}
        <a
          className="inline-flex min-h-11 items-center gap-1 rounded-input text-ui font-semibold text-accent-strong no-underline underline-offset-[3px] hover:text-accent-strong-hover hover:underline"
          href={`${path}.md`}
        >
          View as Markdown
          <Chevron className="shrink-0" size={16} />
        </a>
      </div>
    </header>
  );
}
