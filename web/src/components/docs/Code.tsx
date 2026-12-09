"use client";

import { useState, type ReactNode } from "react";
import { CheckIcon, CopyIcon } from "../Icons";

// Just enough colour to read the code by: comments, strings and a few keywords. Not a full highlighter.
const TOKEN = /(\/\/.*$|(?:^|\s)#\s.*$|"[^"\n]*"|'[^'\n]*'|`[^`]*`|\b(?:import|from|const|await|return|if|new|export|async)\b)/gm;

function highlight(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const t = m[0];
    const at = m.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    const kind = t.trimStart().startsWith("//") || t.trimStart().startsWith("#") ? "c" : /^["'`]/.test(t) ? "s" : "k";
    out.push(
      <span key={at} className={`tok-${kind}`}>
        {t}
      </span>,
    );
    last = at + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A code block with a title bar and a copy button. */
export function CodeBlock({ code, title, lang }: { code: string; title?: string; lang?: string }) {
  const text = code.replace(/^\n+|\s+$/g, "");
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard blocked: the text is still there to select
    }
  };
  return (
    <div className="doc-code">
      <div className="doc-code-bar">
        <span className="doc-code-title">{title ?? lang ?? ""}</span>
        <button type="button" className="doc-code-copy" onClick={copy} aria-label={copied ? "Copied" : "Copy code"}>
          {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre>
        <code>{highlight(text)}</code>
      </pre>
    </div>
  );
}

/** Tabs, for the same thing shown several ways. */
export function Tabs({ tabs }: { tabs: { label: string; content: ReactNode }[] }) {
  const [i, setI] = useState(0);
  return (
    <div className="doc-tabs">
      <div className="doc-tabs-list" role="tablist">
        {tabs.map((t, k) => (
          <button key={t.label} type="button" role="tab" aria-selected={k === i} onClick={() => setI(k)}>
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tabs[i].content}</div>
    </div>
  );
}
