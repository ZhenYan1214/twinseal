import type { ReactNode } from "react";
import { DocsPager } from "@/components/docs/DocsPager";
import { DocsSidebar } from "@/components/docs/DocsSidebar";
import { DocsToc } from "@/components/docs/DocsToc";

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="docs-shell">
      <DocsSidebar />
      <main className="docs-main">
        <article className="docs-article">{children}</article>
        <DocsPager />
      </main>
      <DocsToc />
    </div>
  );
}
