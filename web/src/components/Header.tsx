"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "wagmi";
import { networks, repoUrl } from "@/lib/env";
import { GitHubIcon, Logo } from "./Icons";
import { useNetwork } from "@/lib/network";

const links = [
  { href: "/", label: "Playground" },
  { href: "/audit", label: "Audit log" },
  { href: "/challenge", label: "Challenge" },
  { href: "/mandate", label: "Your mandate" },
  { href: "/docs", label: "Docs" },
];

export function Header() {
  const pathname = usePathname();
  const { isConnected, chainId } = useAccount();
  const { net, select, switchingTo, switchError } = useNetwork();
  const wrongNetwork = isConnected && chainId !== net.chain.id && !switchingTo;

  return (
    <>
      <header className="topbar">
        <div className="container">
          <Link href="/" className="brand" aria-label="TwinSeal home">
            <Logo size={26} />
            TwinSeal
          </Link>
          <nav className="nav" aria-label="Main">
            {links.map((l) => {
              const active = l.href === "/" ? pathname === "/" || pathname === "/trick" : pathname.startsWith(l.href);
              return (
                <Link key={l.href} href={l.href} aria-current={active ? "page" : undefined}>
                  {l.label}
                </Link>
              );
            })}
          </nav>
          <div className="topbar-end">
            {networks.length > 1 && (
              <div className="seg" role="radiogroup" aria-label="Network">
                {networks.map((n) => (
                  <button
                    key={n.key}
                    type="button"
                    role="radio"
                    aria-checked={n.key === net.key}
                    disabled={Boolean(switchingTo)}
                    title={`${n.chain.name} · chain ${n.chain.id}`}
                    onClick={() => select(n.key)}
                  >
                    <span className="dot" style={{ color: n.key === "aevum" ? "var(--good)" : "var(--warn)" }} aria-hidden="true" />
                    {n.label}
                  </button>
                ))}
              </div>
            )}
            <a className="icon-btn" href={repoUrl} target="_blank" rel="noreferrer" title="Source code on GitHub" aria-label="Source code on GitHub">
              <GitHubIcon size={16} />
            </a>
            <ConnectButton chainStatus="icon" showBalance={false} accountStatus="address" label="Connect" />
          </div>
        </div>
      </header>
      {switchingTo && (
        <div className="banner info" role="status">
          <div className="container">
            <span>
              Confirm the switch to <strong>{switchingTo.chain.name}</strong> in your wallet.
            </span>
          </div>
        </div>
      )}
      {switchError && !switchingTo && (
        <div className="banner" role="alert">
          <div className="container">
            <span>{switchError}</span>
          </div>
        </div>
      )}
      {wrongNetwork && (
        <div className="banner" role="alert">
          <div className="container">
            <span>
              Your wallet is on another network. Switch to <strong>{net.chain.name}</strong>.
            </span>
            <button type="button" className="btn sm secondary" onClick={() => select(net.key)}>
              Switch network
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <span>TwinSeal · built on QDay Aevum testnet · MIT</span>
        <nav aria-label="Footer">
          <Link href="/docs">Docs</Link>
          <Link href="/audit">Audit log</Link>
          <a href={repoUrl} target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
