import type { ReactNode } from "react";

import { DocsShell } from "../components/docs/DocsShell";
import { DocsSidebar } from "../components/docs/DocsSidebar";

/**
 * The shell is a layout, so it stays mounted from page to page: the sidebar
 * keeps its scroll position, and a closing drawer or search dialog has
 * somewhere to return focus to.
 */
export default function DocsLayout({ children }: { children: ReactNode }) {
  return <DocsShell sidebar={<DocsSidebar />}>{children}</DocsShell>;
}
