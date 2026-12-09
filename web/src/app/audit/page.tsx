"use client";

import { txUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useMemo, useState } from "react";
import type { Hex } from "viem";
import { useAccount, useConfig } from "wagmi";
import { waitForTransactionReceipt, writeContract } from "wagmi/actions";
import { useVaultLog } from "@/components/useVaultLog";
import { CheckIcon, CrossIcon, ExternalIcon, InboxIcon, PowerIcon } from "@/components/Icons";
import { explain } from "@/lib/errors";
import { twinSealOn, REASONS, REASON_TEXT, usd } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";
import { useNetwork } from "@/lib/network";
import { short } from "@/lib/format";

type Filter = "all" | "payments" | "refused" | "admin";

/** Events shown at first; "Show more" adds two pages at a time. */
const PAGE = 15;

export default function AuditPage() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const config = useConfig();
  const { address } = useAccount();
  const log = useVaultLog();
  const [onlyMine, setOnlyMine] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "good" | "bad"; text: string } | null>(null);

  const view = useMemo(() => {
    const logs = log.data?.logs ?? [];
    const ownerOf = new Map<Hex, string>();
    const names = new Map<string, string>();
    if (d) for (const [n, a] of Object.entries(d.demo.shops)) names.set(a.toLowerCase(), n);
    const mandates = new Map<Hex, { id: Hex; owner: string; agent: string; payees: Set<string>; validUntil: bigint; revoked: boolean; block: bigint }>();
    const pending = new Map<bigint, { id: bigint; mandateId: Hex; payee: string; amount: bigint; open: boolean }>();
    const revokedAllAt = new Map<string, bigint>();
    let paid = 0, refused = 0, paidSum = 0n, refusedSum = 0n, lost = 0n;
    const reasons = new Map<string, number>();
    for (const l of logs) {
      if (l.eventName === "MandateCreated") {
        ownerOf.set(l.args.mandateId, l.args.owner);
        mandates.set(l.args.mandateId, {
          id: l.args.mandateId,
          owner: l.args.owner,
          agent: l.args.agent,
          payees: new Set(l.args.payees.map((a) => a.toLowerCase())),
          validUntil: l.args.mandate.validUntil,
          revoked: false,
          block: l.blockNumber,
        });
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
      if (l.eventName === "Paid") {
        paid++;
        paidSum += l.args.amount;
        // off the list = not a payee of the mandate that paid (the vault makes this impossible; the page checks anyway)
        if (!mandates.get(l.args.mandateId)?.payees.has(l.args.payee.toLowerCase())) lost += l.args.amount;
      }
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
    const now = BigInt(Math.floor(Date.now() / 1000));
    const mine = (owner?: string) => !onlyMine || (address && owner?.toLowerCase() === address.toLowerCase());
    const kind = (e: string): Filter => (e === "Paid" ? "payments" : e === "Refused" ? "refused" : "admin");
    const feed = [...logs]
      .reverse()
      .filter((l) => filter === "all" || kind(l.eventName) === filter || (filter === "payments" && l.eventName === "ApprovalRequested"))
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
      mandates: [...mandates.values()]
        .filter((m) => mine(m.owner))
        .map((m) => ({ ...m, expired: !m.revoked && m.validUntil < now }))
        .reverse(),
      // a held payment on a revoked or expired mandate can never be paid: approving it is refused
      pending: [...pending.values()]
        .filter((p) => p.open && mine(ownerOf.get(p.mandateId)))
        .map((p) => {
          const m = mandates.get(p.mandateId);
          return { ...p, void: Boolean(m && (m.revoked || m.validUntil < now)) };
        }),
      stats: { paid, refused, paidSum, refusedSum, lost, reasons: [...reasons.entries()].sort((a, b) => b[1] - a[1]) },
    };
  }, [log.data, d, onlyMine, address, filter]);

  const who = (a: string) => view.names.get(a.toLowerCase()) ?? short(a);

  async function send(label: string, fn: "approve" | "reject" | "revoke" | "revokeAll", args: readonly unknown[]) {
    if (!d) return;
    setBusy(label);
    setMsg(null);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const hash = await writeContract(config, { address: d.vault, abi: twinSealVaultAbi, functionName: fn, args: args as any, chainId: net.chain.id, type: "legacy" } as any);
      const r = await waitForTransactionReceipt(config, { hash, chainId: net.chain.id });
      if (r.status !== "success") throw new Error("The transaction reverted.");
      setMsg({ tone: "good", text: `${label}: done.` });
      void log.refetch();
    } catch (e) {
      setMsg({ tone: "bad", text: `${label}: ${explain(e)}` });
    } finally {
      setBusy(null);
    }
  }

  if (!d)
    return (
      <main className="container page">
        <div className="notice warn">TwinSeal isn&apos;t deployed on {net.label} yet.</div>
      </main>
    );

  const isOwner = (owner?: string) => Boolean(address && owner && owner.toLowerCase() === address.toLowerCase());
  const s = view.stats;
  const role = (id: Hex) =>
    id === d.demo.mandateId ? "Demo agent" : id === d.demo.salamiMandateId ? "Salami demo" : id === d.demo.revokedMandateId ? "Revoke demo" : id === d.demo.expiredMandateId ? "Expiry demo" : "";
  const maxReason = Math.max(1, ...s.reasons.map(([, n]) => n));
  const txLink = (hash: string, text: string) =>
    net.hasExplorer ? (
      <a href={txUrl(hash)} target="_blank" rel="noreferrer" className="mono">
        {text} <ExternalIcon />
      </a>
    ) : (
      <span className="mono faint">{text}</span>
    );

  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1>Audit log</h1>
          <p>Every payment and every refusal, read straight from the chain.</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} disabled={!address} />
          Only my mandates
        </label>
      </div>

      <section className="kpis">
        <div className="panel kpi">
          <span className="label">Payments</span>
          <span className="kpi-value">{s.paid}</span>
          <span className="kpi-sub">{usd(s.paidSum)} tUSD8 to allowed shops</span>
        </div>
        <div className="panel kpi">
          <span className="label">Refused</span>
          <span className="kpi-value bad">{s.refused}</span>
          <span className="kpi-sub">requests recorded on chain, retries included</span>
        </div>
        <div className="panel kpi">
          <span className="label">Asked for, refused</span>
          <span className="kpi-value">
            {usd(s.refusedSum)}
            <small>tUSD8</small>
          </span>
          <span className="kpi-sub">the sum of refused requests; nothing moved</span>
        </div>
        <div className="panel kpi">
          <span className="label">Paid off the list</span>
          <span className="kpi-value good">
            {usd(s.lost)}
            <small>tUSD8</small>
          </span>
          <span className="kpi-sub">paid to anyone not on that mandate&apos;s list</span>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <h2>Why payments were refused</h2>
          </div>
          <div className="panel-body">
            {s.reasons.length === 0 ? (
              <div className="empty" style={{ padding: 20 }}>No refusals yet.</div>
            ) : (
              <div className="bars">
                {s.reasons.map(([r, n]) => (
                  <div key={r} className="bar-row">
                    <div className="bar-top">
                      <span>{REASON_TEXT[r as keyof typeof REASON_TEXT]}</span>
                      <span>{n}</span>
                    </div>
                    <div className="meter red">
                      <span style={{ width: `${(n / maxReason) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Waiting for the owner</h2>
            {view.pending.length > 0 && <span className="badge warn">{view.pending.length}</span>}
          </div>
          {view.pending.length === 0 ? (
            <div className="empty grow">
              <InboxIcon />
              <span>
                <b className="empty-title">Nothing waiting for approval</b>
                Payments above a mandate&apos;s approval line stop here until the owner approves or rejects them.
              </span>
              <Link href="/" className="btn sm ghost">
                Try one in the Playground
              </Link>
            </div>
          ) : (
            view.pending.map((p) => (
              <div key={p.id.toString()} className="list-row">
                <div>
                  <div style={{ fontWeight: 550 }}>
                    {usd(p.amount)} tUSD8 → {who(p.payee)}
                  </div>
                  <div className="fine">
                    Request #{p.id.toString()} · owner {short(view.ownerOf.get(p.mandateId) ?? "")}
                    {p.void && " · the mandate was revoked or has expired, so this can't be paid"}
                  </div>
                </div>
                {p.void ? (
                  isOwner(view.ownerOf.get(p.mandateId)) ? (
                    <button className="btn sm ghost" disabled={Boolean(busy)} onClick={() => send(`Clear #${p.id}`, "reject", [p.id])}>
                      Clear
                    </button>
                  ) : (
                    <span className="badge">Void</span>
                  )
                ) : isOwner(view.ownerOf.get(p.mandateId)) ? (
                  <div style={{ display: "flex", gap: 6 }}>
                    <button className="btn sm" disabled={Boolean(busy)} onClick={() => send(`Approve #${p.id}`, "approve", [p.id])}>
                      <CheckIcon size={12} /> Approve
                    </button>
                    <button className="btn sm ghost" disabled={Boolean(busy)} onClick={() => send(`Reject #${p.id}`, "reject", [p.id])}>
                      <CrossIcon size={12} /> Reject
                    </button>
                  </div>
                ) : (
                  <span className="badge warn">Held</span>
                )}
              </div>
            ))
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Mandates</h2>
          {address && (
            <button
              className="btn sm danger"
              disabled={Boolean(busy)}
              title="Stops every mandate you created, cancels any you signed but haven't submitted, and voids held payments. One wallet click."
              onClick={() => send("Revoke all my mandates", "revokeAll", [])}
            >
              <PowerIcon size={13} /> Revoke all mine
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Mandate</th>
                <th>Owner</th>
                <th>Agent</th>
                <th>Status</th>
                <th className="right" />
              </tr>
            </thead>
            <tbody>
              {view.mandates.map((m) => (
                <tr key={m.id}>
                  <td>
                    <span className="addr">{m.id.slice(0, 10)}…{m.id.slice(-4)}</span>
                    {role(m.id) && (
                      <span className="badge accent" style={{ marginLeft: 8 }}>
                        {role(m.id)}
                      </span>
                    )}
                  </td>
                  <td className="addr">{short(m.owner)}</td>
                  <td className="addr">{short(m.agent)}</td>
                  <td>
                    {m.revoked ? (
                      <span className="badge"><span className="dot" /> Revoked</span>
                    ) : m.expired ? (
                      <span className="badge warn"><span className="dot" /> Expired</span>
                    ) : (
                      <span className="badge good"><span className="dot" /> Active</span>
                    )}
                  </td>
                  <td className="right">
                    {!m.revoked && isOwner(m.owner) && (
                      <button className="btn sm ghost" disabled={Boolean(busy)} onClick={() => send("Revoke mandate", "revoke", [m.id])}>
                        Revoke
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel-foot">Granting power takes two signatures. Taking it away takes one.</div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Events</h2>
          <div className="seg" role="radiogroup" aria-label="Filter events">
            {(["all", "payments", "refused", "admin"] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                onClick={() => {
                  setFilter(f);
                  setLimit(PAGE);
                }}
              >
                {f === "all" ? "All" : f === "payments" ? "Payments" : f === "refused" ? "Refused" : "Owner actions"}
              </button>
            ))}
          </div>
        </div>
        {log.error && (
          <div className="panel-body">
            <div className="notice bad">{explain(log.error)}</div>
          </div>
        )}
        {view.feed.length === 0 ? (
          <div className="empty">
            <InboxIcon />
            No events here yet.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table events">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Detail</th>
                  <th className="right">Amount</th>
                  <th className="right">Block</th>
                </tr>
              </thead>
              <tbody>
                {view.feed.slice(0, limit).map((l) => {
                  const a = l.args as Record<string, unknown>;
                  let tone = "idle", name: string = l.eventName, detail = "", amount = "";
                  if (l.eventName === "Paid") (tone = "good"), (name = "Paid"), (detail = `to ${who(a.payee as string)}`), (amount = usd(a.amount as bigint));
                  if (l.eventName === "Refused") {
                    const r = REASONS[Number(a.reason)];
                    tone = "bad";
                    name = "Refused";
                    detail = `to ${who(a.payee as string)} · ${REASON_TEXT[r]}`;
                    amount = usd(a.amount as bigint);
                  }
                  if (l.eventName === "ApprovalRequested") (tone = "warn"), (name = "Held"), (detail = `to ${who(a.payee as string)} · waiting for the owner`), (amount = usd(a.amount as bigint));
                  if (l.eventName === "ApprovalResolved") (name = a.approved ? "Approved" : "Closed"), (detail = `request #${a.requestId}${a.approved ? "" : " · not paid (rejected, withdrawn by the agent, or void)"}`);
                  if (l.eventName === "MandateCreated") (tone = "good"), (name = "Mandate created"), (detail = "ECDSA + ML-DSA-65 verified on chain");
                  if (l.eventName === "MandateRevoked") (name = "Mandate revoked"), (detail = "");
                  if (l.eventName === "AllRevoked") (name = "Kill switch"), (detail = `${short(a.owner as string)} revoked every mandate`);
                  if (l.eventName === "Deposited") (name = "Deposit"), (amount = usd(a.amount as bigint));
                  if (l.eventName === "Withdrawn") (name = "Withdrawal"), (detail = "signed with ML-DSA-65"), (amount = usd(a.amount as bigint));
                  if (l.eventName === "PqKeySet") (tone = "good"), (name = "Post-quantum key set"), (detail = "");
                  return (
                    <tr key={`${l.transactionHash}-${l.logIndex}`}>
                      <td>
                        <span className={`ev ${tone}`}>
                          <span className="dot" />
                          <span style={{ color: "var(--text)", fontWeight: 500 }}>{name}</span>
                        </span>
                      </td>
                      <td className="wrap muted">{detail}</td>
                      <td className="right num">{amount && `${amount} tUSD8`}</td>
                      <td className="right">{txLink(l.transactionHash, l.blockNumber.toString())}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {view.feed.length > limit && (
          <div className="more-row">
            <button type="button" className="btn sm ghost" onClick={() => setLimit((n) => n + PAGE * 2)}>
              Show more · {view.feed.length - limit} older
            </button>
          </div>
        )}
        <div className="panel-foot">
          Newest first · {Math.min(limit, view.feed.length)} of {view.feed.length}{log.data ? ` · up to block ${log.data.head}` : ""}
          {log.isFetching ? " · refreshing…" : ""}
        </div>
      </section>

      {(busy || msg) && (
        <div className="toast-stack">
          <div className={`toast ${msg?.tone ?? ""}`} role="status">
            {busy ? <span className="spinner" /> : msg?.tone === "good" ? <CheckIcon /> : <CrossIcon />}
            <span>{busy ? `${busy}… confirm in your wallet` : msg?.text}</span>
            {!busy && (
              <button className="close" aria-label="Dismiss" onClick={() => setMsg(null)}>
                ×
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
