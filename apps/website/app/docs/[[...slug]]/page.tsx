import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { loadDocsPage } from "../../../lib/docs/load";
import { resolvePrevNext } from "../../../lib/docs/prev-next";
import { JsonLd } from "../../../lib/seo/JsonLd";
import {
  buildBreadcrumbSchema,
  buildPageSchema,
  resolvePageMetadata,
  type PageDescriptor,
} from "../../../lib/seo/page";
import { getDocsBreadcrumbItems } from "../../components/docs/DocsBreadcrumb";
import { DocsOnThisPage } from "../../components/docs/DocsOnThisPage";
import { DocsPageHeader } from "../../components/docs/DocsPageHeader";
import { DocsPageFooter } from "../../components/docs/DocsPageFooter";
import { DocsPrevNext } from "../../components/docs/DocsPrevNext";
import { DocsArticle } from "../../components/docs/DocsShell";
import { DocsTOC } from "../../components/docs/DocsTOC";
import { docsNav } from "../_nav";

interface Params {
  slug?: string[];
}

/**
 * Prerenders every page in the sidebar. Other slugs still render on request,
 * which is how an unknown one reaches the docs 404.
 */
export function generateStaticParams(): { slug: string[] }[] {
  return docsNav.flatMap(({ items }) =>
    items.map(({ href }) => ({ slug: href.split("/").slice(2) })),
  );
}

function pathFor(slug: string[]): string {
  return slug.length ? `/docs/${slug.join("/")}` : "/docs/getting-started";
}

function docsDescriptor({
  path,
  title,
  description,
}: {
  path: string;
  title: string;
  description: string;
}): PageDescriptor {
  return {
    title: `${title} | pretable docs`,
    description,
    canonicalPath: path,
    schemaHeadline: title,
    kind: "techArticle",
    markdownAlternate: `${path}.md`,
    breadcrumb: getDocsBreadcrumbItems({ path, title }),
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<Params>;
}): Promise<Metadata> {
  const { slug = [] } = await params;
  const path = pathFor(slug);
  let result;
  try {
    result = await loadDocsPage(slug);
  } catch {
    notFound();
  }

  return {
    ...resolvePageMetadata(
      docsDescriptor({
        path,
        title: result.frontmatter.title,
        description: result.frontmatter.description,
      }),
    ),
    other: { "x-llms-txt": "/llms.txt" },
  };
}

export default async function Page({ params }: { params: Promise<Params> }) {
  const { slug = [] } = await params;
  let result;
  try {
    result = await loadDocsPage(slug);
  } catch {
    notFound();
  }
  const path = pathFor(slug);
  const { prev, next } = resolvePrevNext(path, docsNav);
  const descriptor = docsDescriptor({
    path,
    title: result.frontmatter.title,
    description: result.frontmatter.description,
  });
  const breadcrumbSchema = buildBreadcrumbSchema(descriptor);
  return (
    <DocsArticle toc={<DocsTOC headings={result.headings} />}>
      <JsonLd data={buildPageSchema(descriptor)} />
      {breadcrumbSchema ? <JsonLd data={breadcrumbSchema} /> : null}
      <DocsPageHeader
        title={result.frontmatter.title}
        description={result.frontmatter.description}
        path={path}
      />
      {/* An API reference opens with its own index. */}
      {slug.at(-1) === "api-reference" ? null : (
        <DocsOnThisPage headings={result.headings} />
      )}
      <div className="docs-prose">{result.content}</div>
      <DocsPageFooter file={result.file} />
      <DocsPrevNext prev={prev} next={next} />
    </DocsArticle>
  );
}
