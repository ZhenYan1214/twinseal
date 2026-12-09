"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { repoUrl } from "@/lib/env";
import { GitHubIcon } from "../Icons";

interface Item {
  id: string;
  text: string;
  level: number;
}

/** Right column: this page's headings, with the one being read highlighted. */
export function DocsToc() {
  const pathname = usePathname();
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    const heads = Array.from(document.querySelectorAll<HTMLElement>(".docs-article h2[id], .docs-article h3[id]"));
    setItems(heads.map((h) => ({ id: h.id, text: h.textContent ?? "", level: h.tagName === "H3" ? 3 : 2 })));
    if (!heads.length) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      // the last heading that has scrolled above the reading line; the last one once the page bottom is reached
      const line = 140;
      let current = heads[0].id;
      for (const h of heads) if (h.getBoundingClientRect().top <= line) current = h.id;
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = heads[heads.length - 1].id;
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [pathname]);

  const file = pathname === "/docs" ? "web/src/app/docs/page.tsx" : `web/src/app${pathname}/page.tsx`;

  return (
    <aside className="docs-toc" aria-label="On this page">
      {items.length > 1 && (
        <>
          <p className="docs-toc-title">On this page</p>
          <nav>
            {items.map((i) => (
              <a key={i.id} href={`#${i.id}`} data-level={i.level} aria-current={active === i.id ? "location" : undefined}>
                {i.text}
              </a>
            ))}
          </nav>
        </>
      )}
      <a className="docs-toc-edit" href={`${repoUrl}/blob/main/${file}`} target="_blank" rel="noreferrer">
        <GitHubIcon size={13} /> View this page&apos;s source
      </a>
    </aside>
  );
}
