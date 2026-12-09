"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { docByHref, docGroups, docPages } from "@/lib/docsNav";
import { ChevronIcon, MenuIcon, SearchIcon } from "../Icons";

/** Left column: the docs' pages in groups, a search box, and on small screens a menu button that opens them. */
export function DocsSidebar() {
  const pathname = usePathname();
  const current = docByHref(pathname);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // a page change closes the mobile menu and clears the search
  useEffect(() => {
    setOpen(false);
    setQuery("");
  }, [pathname]);

  // "/" focuses search, as on most docs sites
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || t?.closest("input, textarea, [contenteditable]")) return;
      e.preventDefault();
      setOpen(true);
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return null;
    return docPages.filter((p) => {
      const text = `${p.title} ${p.blurb} ${p.keywords ?? ""}`.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [query]);

  return (
    <aside className="docs-side" data-open={open || undefined}>
      <button type="button" className="docs-side-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MenuIcon size={15} />
        <span className="docs-side-toggle-where">
          {current ? (
            <>
              <span className="muted">{current.group.label}</span>
              <span aria-hidden="true"> / </span>
              {current.page.title}
            </>
          ) : (
            "Docs"
          )}
        </span>
        <span className="docs-side-toggle-chev">
          <ChevronIcon size={14} />
        </span>
      </button>

      <div className="docs-side-panel">
        <label className="docs-search">
          <SearchIcon size={14} />
          <input
            ref={input}
            type="search"
            placeholder="Search docs"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            aria-label="Search docs"
          />
          <kbd aria-hidden="true">/</kbd>
        </label>

        {results ? (
          <div className="docs-results" role="list" aria-live="polite">
            {results.length === 0 ? (
              <p className="fine docs-results-none">No page matches &ldquo;{query}&rdquo;.</p>
            ) : (
              results.map((p) => (
                <Link key={p.href} href={p.href} role="listitem" className="docs-result">
                  <span className="docs-result-title">{p.title}</span>
                  <span className="docs-result-blurb">{p.blurb}</span>
                </Link>
              ))
            )}
          </div>
        ) : (
          <nav aria-label="Docs">
            {docGroups.map((g) => (
              <div key={g.label} className="docs-group">
                <p className="docs-group-label">{g.label}</p>
                {g.pages.map((p) => (
                  <Link key={p.href} href={p.href} aria-current={current?.page.href === p.href ? "page" : undefined}>
                    {p.title}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
        )}
      </div>
    </aside>
  );
}
