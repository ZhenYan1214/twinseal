"use client";

import { txUrl } from "@aevum-kit/aevum";
import { Fragment, useMemo, useState } from "react";
import type { Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useVaultLog } from "@/components/useVaultLog";
import { explain } from "@/lib/errors";
import { twinSealOn, REASONS, REASON_TEXT, usd } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/order";

export default function AuditPage() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const config = useConfig();
  const { address } = useAccount();
  const log = useVaultLog();
  const [onlyMine, setOnlyMine] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const view = useMemo(() => {
    const logs = log.data?.logs ?? [];
    const ownerOf = new Map<Hex, string>();
    const names = new Map<string, string>();
    if (d) for (const [n, a] of Object.entries(d.demo.shops)) names.set(a.toLowerCase(), n);
    const mandates = new Map<Hex, { id: Hex; owner: string; agent: string; revoked: boolean; block: bigint }>();
    const pending = new Map<bigint, { id: bigint; mandateId: Hex; payee: string; amount: bigint; open: boolean }>();
    const revokedAllAt = new Map<string, bigint>();
    let paid = 0, refused = 0, paidSum = 0n, refusedSum = 0n;
    const reasons = new Map<string, number>();
    for (const l of logs) {
      if (l.eventName === "MandateCreated") {
        ownerOf.set(l.args.mandateId, l.args.owner);
        mandates.set(l.args.mandateId, { id: l.args.mandateId, owner: l.args.owner, agent: l.args.agent, revoked: false, block: l.blockNumber });
      }
      if (l.eventName === "MandateRevoked") {
        const m = mandates.get(l.args.mandateId);
        if (m) m.revoked = true;
      }
      if (l.eventName === "AllRevoked") revokedAllAt.set(l.args.owner.toLowerCase(), l.blockNumber);
      if (l.eventName === "ApprovalRequested")
        pending.set(l.args.requestId, { id: l.args.requestId, mandateId: l.args.mandateId, payee: l.args.payee, amount: l.args.amount, open: true });
      if (l.eventName === "ApprovalResolved") {
        const p = pending.get(l.args.requestId);
        if (p) p.open = false;
      }
      if (l.eventName === "Paid") (paid++, (paidSum += l.args.amount));
      if (l.eventName === "Refused") {
        refused++;
        refusedSum += l.args.amount;
        const r = REASONS[Number(l.args.reason)];
        reasons.set(r, (reasons.get(r) ?? 0) + 1);
      }
    }
    for (const m of mandates.values()) {
      const at = revokedAllAt.get(m.owner.toLowerCase());
      if (at !== undefined && at >= m.block) m.revoked = true;
    }
    const mine = (owner?: string) => !onlyMine || (address && owner?.toLowerCase() === address.toLowerCase());
    const feed = [...logs]
      .reverse()
      .filter((l) => {
        if (!onlyMine) return true;
        const args = l.args as Record<string, unknown>;
        const id = args.mandateId as Hex | undefined;
        return mine((args.owner as string | undefined) ?? (id ? ownerOf.get(id) : undefined));
      })
      .slice(0, 200);
    return {
      feed,
      names,
      ownerOf,
      mandates: [...mandates.values()].filter((m) => mine(m.owner)).reverse(),
      pending: [...pending.values()].filter((p) => p.open && mine(ownerOf.get(p.mandateId))),
      stats: { paid, refused, paidSum, refusedSum, reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]) },
    };
  }, [log.data, d, onlyMine, address]);

  const who = (a: string) => view.names.get(a.toLowerCase()) ?? short(a);

  async function send(label: string, fn: "approve" | "reject" | "revoke" | "revokeAll", args: readonly unknown[]) {
    if (!d) return;
    setBusy(label);
    setMsg(null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hash = await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: fn, args: args as any, chainId: net.chain.id, type: "legacy" } as any);
      await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      setMsg({ tone: "good", text: `${label}: done.` });
      void log.refetch();
    } catch (e) {
      setMsg({ tone: "bad", text: `${label}: ${explain(e)}` });
    } finally {
      setBusy(null);
    }
  }

  if (!d) return <main className="shell"><div className="notice warn">TwinSeal isn&apos;t deployed on {net.label}.</div></main>;

  const isOwner = (owner?: string) => Boolean(address && owner && owner.toLowerCase() === address.toLowerCase());
  const s = view.stats;
  return (
    <main className="shell">
      <div className="page-head">
        <div>
          <p className="eyebrow">TwinSeal · {net.label}</p>
          <h1>Audit log</h1>
          <p className="lede">
            Every payment the vault made and every one it refused, read from the chain&apos;s events. A refusal is recorded on chain with its
            reason, so nobody has to trust this website&apos;s word for it.
          </p>
        </div>
        <label className="fine">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} disabled={!address} /> Only my mandates
        </label>
      </div>

      {msg && <div className={`notice ${msg.tone}`}>{msg.text}</div>}

      <div className="grid-2">
        <section className="card">
          <h2>Paid vs refused</h2>
          <p className="sub">All agents, all mandates on this vault.</p>
          <dl className="kv">
            <dt>Paid</dt>
            <dd>
              {s.paid} payments · {usd(s.paidSum)} tUSD8
            </dd>
            <dt>Refused</dt>
            <dd>
              {s.refused} attempts · {usd(s.refusedSum)} tUSD8 kept
            </dd>
            {s.reasons.map(([r, n]) => (
              <Fragment key={r}>
                <dt>· {r}</dt>
                <dd>{n}</dd>
              </Fragment>
            ))}
          </dl>
        </section>

        <section className="card">
          <h2>Waiting for the owner</h2>
          <p className="sub">Payments above the approval threshold. Only the mandate&apos;s owner can approve or reject.</p>
          {view.pending.length === 0 && <p className="empty">Nothing waiting.</p>}
          {view.pending.map((p) => (
            <div key={p.id.toString()} className="check">
              <span className="chip warn">…</span>
              <div className="check-body">
                <div className="check-top">
                  <span className="check-title">
                    #{p.id.toString()} · {usd(p.amount)} tUSD8 → {who(p.payee)}
                  </span>
                </div>
                {isOwner(view.ownerOf.get(p.mandateId)) ? (
                  <div className="row check-action">
                    <button className="btn small" disabled={Boolean(busy)} onClick={() => send(`Approve #${p.id}`, "approve", [p.id])}>
                      Approve
                    </button>
                    <button className="btn small secondary" disabled={Boolean(busy)} onClick={() => send(`Reject #${p.id}`, "reject", [p.id])}>
                      Reject
                    </button>
                  </div>
                ) : (
                  <div className="check-detail">Mandate owner {short(view.ownerOf.get(p.mandateId) ?? "")}</div>
                )}
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="card" style={{ marginTop: 20 }}>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2>Mandates</h2>
          {address && (
            <button className="btn small warn" disabled={Boolean(busy)} onClick={() => send("Revoke all my mandates", "revokeAll", [])}>
              Kill switch: revoke all mine
            </button>
          )}
        </div>
        <p className="sub">Granting power needs two signatures. Taking it away needs one click from the owner.</p>
        {view.mandates.map((m) => (
          <div key={m.id} className="check">
            <span className={`chip ${m.revoked ? "idle" : "ok"}`}>{m.revoked ? "–" : "✓"}</span>
            <div className="check-body">
              <div className="check-top">
                <span className="check-title num">{m.id.slice(0, 18)}…</span>
                <span className="check-value">{m.revoked ? "revoked" : "active"}</span>
              </div>
              <div className="check-detail">
                owner {short(m.owner)} · agent {short(m.agent)}
                {m.id === d.demo.mandateId && " · the demo mandate"}
              </div>
              {!m.revoked && isOwner(m.owner) && (
                <div className="check-action">
                  <button className="btn small secondary" disabled={Boolean(busy)} onClick={() => send("Revoke mandate", "revoke", [m.id])}>
                    Revoke
                  </button>
                </div>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="card" style={{ marginTop: 20 }}>
        <h2>Events</h2>
        <p className="sub">
          Newest first{log.data ? ` · up to block ${log.data.head}` : ""}
          {log.isFetching ? " · refreshing…" : ""}
        </p>
        {log.error && <div className="notice bad">{explain(log.error)}</div>}
        {view.feed.map((l) => {
          const a = l.args as Record<string, unknown>;
          let tone = "idle", title: string = l.eventName, detail = "";
          if (l.eventName === "Paid") (tone = "ok"), (title = `Paid ${usd(a.amount as bigint)} tUSD8 → ${who(a.payee as string)}`);
          if (l.eventName === "Refused") {
            const r = REASONS[Number(a.reason)];
            tone = "bad";
            title = `Refused ${usd(a.amount as bigint)} tUSD8 → ${who(a.payee as string)}`;
            detail = `${r}: ${REASON_TEXT[r]}`;
          }
          if (l.eventName === "ApprovalRequested") (tone = "warn"), (title = `Needs approval: ${usd(a.amount as bigint)} tUSD8 → ${who(a.payee as string)}`);
          if (l.eventName === "ApprovalResolved") title = `Request #${a.requestId} ${a.approved ? "approved" : "rejected"} by the owner`;
          if (l.eventName === "MandateCreated") (tone = "ok"), (title = "Mandate created (ECDSA + ML-DSA-65 verified on chain)");
          if (l.eventName === "MandateRevoked") title = "Mandate revoked";
          if (l.eventName === "AllRevoked") title = `Owner ${short(a.owner as string)} revoked every mandate`;
          if (l.eventName === "Deposited") title = `Deposit ${usd(a.amount as bigint)} tUSD8`;
          if (l.eventName === "Withdrawn") title = `Withdrawal ${usd(a.amount as bigint)} tUSD8 (signed with ML-DSA-65)`;
          if (l.eventName === "PqKeySet") title = "Post-quantum key registered";
          return (
            <div key={`${l.transactionHash}-${l.logIndex}`} className="check">
              <span className={`chip ${tone}`} />
              <div className="check-body">
                <div className="check-top">
                  <span className="check-title">{title}</span>
                  <span className="check-value">
                    {net.hasExplorer ? (
                      <a href={txUrl(l.transactionHash)} target="_blank" rel="noreferrer">
                        block {l.blockNumber.toString()}
                      </a>
                    ) : (
                      `block ${l.blockNumber}`
                    )}
                  </span>
                </div>
                {detail && <div className="check-detail">{detail}</div>}
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}
