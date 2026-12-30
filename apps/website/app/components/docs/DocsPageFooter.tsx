import { GITHUB_URL } from "../chrome/site-links";
import { TextLink } from "../ui/TextLink";

/** Closes the article: where its source is, above previous and next. */
export function DocsPageFooter({ file }: { file: string }) {
  return (
    <div className="mt-16 border-t border-rule pt-3">
      <TextLink
        href={`${GITHUB_URL}/edit/main/apps/website/content/docs/${file}`}
      >
        Edit this page on GitHub
      </TextLink>
    </div>
  );
}
