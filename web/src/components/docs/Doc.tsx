import Image, { type StaticImageData } from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { links } from "@aevum-kit/aevum";
import { docByHref } from "@/lib/docsNav";
import { ArrowRightIcon, CheckIcon, ExternalIcon, InfoIcon, WarnIcon } from "../Icons";

/** Group, title and lead of a docs page. The title comes from the docs' page list unless `title` is given. */
export function DocHeader({ href, title, lead }: { href: string; title?: string; lead?: ReactNode }) {
  const at = docByHref(href);
  return (
    <header className="doc-header">
      <p className="doc-eyebrow">{at?.group.label ?? "Docs"}</p>
      <h1>{title ?? at?.page.title}</h1>
      {lead && <p className="doc-lead">{lead}</p>}
    </header>
  );
}

/** A diagram. Click to open it full size. */
export function Figure({ src, alt, caption, preload }: { src: StaticImageData; alt: string; caption?: ReactNode; preload?: boolean }) {
  return (
    <figure className="doc-figure">
      <a href={src.src} target="_blank" rel="noreferrer" title="Open full size">
        <Image src={src} alt={alt} sizes="(max-width: 900px) 100vw, 800px" placeholder="blur" preload={preload} />
      </a>
      <figcaption className={caption ? undefined : "hint-only"}>
        {caption}
        <span className="doc-figure-hint">{caption ? " · " : ""}Tap the diagram to open it full size</span>
      </figcaption>
    </figure>
  );
}

const calloutIcon = { note: InfoIcon, tip: CheckIcon, warn: WarnIcon };

export function Callout({ kind = "note", title, children }: { kind?: "note" | "tip" | "warn"; title?: string; children: ReactNode }) {
  const Icon = calloutIcon[kind];
  return (
    <div className={`doc-callout ${kind}`}>
      <span className="doc-callout-icon">
        <Icon size={15} />
      </span>
      <div>
        {title && <p className="doc-callout-title">{title}</p>}
        <div className="doc-callout-body">{children}</div>
      </div>
    </div>
  );
}

/** A grid of link cards. */
export function Cards({ children, cols = 2 }: { children: ReactNode; cols?: 2 | 3 }) {
  return <div className={`doc-cards cols-${cols}`}>{children}</div>;
}

export function Card({ href, icon, title, children }: { href: string; icon?: ReactNode; title: string; children: ReactNode }) {
  const external = /^https?:/.test(href);
  const body = (
    <>
      {icon && <span className="doc-card-icon">{icon}</span>}
      <span className="doc-card-title">
        {title}
        <span className="doc-card-arrow">{external ? <ExternalIcon size={12} /> : <ArrowRightIcon size={13} />}</span>
      </span>
      <span className="doc-card-text">{children}</span>
    </>
  );
  return external ? (
    <a className="doc-card" href={href} target="_blank" rel="noreferrer">
      {body}
    </a>
  ) : (
    <Link className="doc-card" href={href}>
      {body}
    </Link>
  );
}

/** Rows of icon, title and text: for lists of ideas that are too long for bullets. */
export function Features({ children }: { children: ReactNode }) {
  return <div className="doc-features">{children}</div>;
}

export function Feature({ icon, title, children, tone }: { icon: ReactNode; title: string; children: ReactNode; tone?: "good" | "warn" | "bad" | "pq" }) {
  return (
    <div className="doc-feature">
      <span className={`doc-feature-icon ${tone ?? ""}`}>{icon}</span>
      <div>
        <p className="doc-feature-title">{title}</p>
        <div className="doc-feature-text">{children}</div>
      </div>
    </div>
  );
}

/** Numbered steps. */
export function Steps({ children }: { children: ReactNode }) {
  return <ol className="doc-steps">{children}</ol>;
}

export function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li>
      <p className="doc-step-title">{title}</p>
      <div className="doc-step-body">{children}</div>
    </li>
  );
}

/** Big numbers in a row. */
export function Stats({ items }: { items: { value: ReactNode; label: ReactNode }[] }) {
  return (
    <div className="doc-stats">
      {items.map((s, i) => (
        <div key={i} className="doc-stat">
          <span className="doc-stat-value">{s.value}</span>
          <span className="doc-stat-label">{s.label}</span>
        </div>
      ))}
    </div>
  );
}

export function Addr({ a, short }: { a: string; short?: boolean }) {
  return (
    <a href={`${links.explorer}/address/${a}`} target="_blank" rel="noreferrer" className="doc-addr">
      <code>{short ? `${a.slice(0, 6)}…${a.slice(-4)}` : a}</code>
    </a>
  );
}

export function Tx({ hash }: { hash: string }) {
  return (
    <a href={`${links.explorer}/tx/${hash}`} target="_blank" rel="noreferrer" className="doc-addr">
      <code>{`${hash.slice(0, 10)}…`}</code>
      <ExternalIcon size={11} />
    </a>
  );
}

/** A heading that the right-hand "On this page" list picks up. */
export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id}>
      <a href={`#${id}`} className="doc-anchor">
        {children}
      </a>
    </h2>
  );
}

export function H3({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h3 id={id}>
      <a href={`#${id}`} className="doc-anchor">
        {children}
      </a>
    </h3>
  );
}
