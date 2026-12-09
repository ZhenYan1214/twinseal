"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { docByHref, docPages } from "@/lib/docsNav";

/** Previous and next page, at the bottom of every docs page. */
export function DocsPager() {
  const at = docByHref(usePathname());
  if (!at) return null;
  const prev = docPages[at.index - 1];
  const next = docPages[at.index + 1];
  return (
    <nav className="docs-pager" aria-label="Previous and next page">
      {prev ? (
        <Link href={prev.href} className="docs-pager-link">
          <span className="docs-pager-dir">← Previous</span>
          <span className="docs-pager-title">{prev.title}</span>
        </Link>
      ) : (
        <span />
      )}
      {next && (
        <Link href={next.href} className="docs-pager-link next">
          <span className="docs-pager-dir">Next →</span>
          <span className="docs-pager-title">{next.title}</span>
        </Link>
      )}
    </nav>
  );
}
