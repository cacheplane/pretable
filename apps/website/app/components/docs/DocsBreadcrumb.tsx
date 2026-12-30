import Link from "next/link";

import { docsNav } from "../../docs/_nav";
import { Chevron } from "../ui/icons";

export interface DocsBreadcrumbItem {
  name: string;
  path: string;
}

export function getDocsBreadcrumbItems({
  path,
  title,
}: {
  path: string;
  title: string;
}): readonly DocsBreadcrumbItem[] {
  const section = docsNav.find((candidate) =>
    candidate.items.some((item) => item.href === path),
  );
  if (!section) {
    throw new Error(`Docs navigation has no breadcrumb section for ${path}`);
  }

  if (section.items[0]?.href === path) {
    return [{ name: section.title, path }];
  }

  return [
    { name: section.title, path: section.items[0].href },
    { name: title, path },
  ];
}

export function DocsBreadcrumb({
  path,
  title,
}: {
  path: string;
  title: string;
}) {
  const [group, page] = getDocsBreadcrumbItems({ path, title });
  if (!group) {
    throw new Error(`Docs breadcrumb has no items for ${path}`);
  }

  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1.5 text-caption text-muted">
        {page ? (
          <>
            <li>
              <Link
                className="rounded-input text-muted no-underline underline-offset-[3px] hover:text-ink hover:underline"
                href={group.path}
              >
                {group.name}
              </Link>
            </li>
            <li aria-hidden="true">
              <Chevron size={14} />
            </li>
            <li aria-current="page" className="text-ink">
              {page.name}
            </li>
          </>
        ) : (
          <li aria-current="page">{group.name}</li>
        )}
      </ol>
    </nav>
  );
}
