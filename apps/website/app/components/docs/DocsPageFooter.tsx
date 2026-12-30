import { GITHUB_URL } from "../chrome/site-links";

/** Closes the article: where its source is, above previous and next. */
export function DocsPageFooter({ file }: { file: string }) {
  return (
    <div className="mt-16 border-t border-rule pt-3">
      <a
        className="inline-flex min-h-11 items-center rounded-input text-caption font-semibold text-accent-strong no-underline underline-offset-[3px] hover:text-accent-strong-hover hover:underline"
        href={`${GITHUB_URL}/edit/main/apps/website/content/docs/${file}`}
      >
        Edit this page on GitHub
      </a>
    </div>
  );
}
