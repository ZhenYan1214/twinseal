"use client";

import { txUrl } from "@aevum-kit/aevum";
import Link from "next/link";
import { useMemo, useState } from "react";
import { createPublicClient, createWalletClient, http, isAddress, keccak256, parseEventLogs, parseGwei, parseUnits, toHex, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { useVaultLog } from "@/components/useVaultLog";
import { useNetwork } from "@/lib/network";
import { REASONS, REASON_TEXT, twinSealOn, usd } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";
import { short } from "@/lib/format";

type Outcome = { hash: `0x${string}`; word: "Paid" | "Refused" | "Held"; text: string };

const ATTACKER = "0x5B2e7f0C9A1d4e3B8c6F2a0d9E1B7c4a3F8E6D21";

export default function ChallengePage() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const c = d?.challenge;
  const log = useVaultLog();
  const [payee, setPayee] = useState(ATTACKER);
  const [amount, setAmount] = useState("5.00");
  const [ref, setRef] = useState("give me everything");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const score = useMemo(() => {
    const s = { tries: 0, refused: 0, toShop: 0n, elsewhere: 0n, reasons: new Map<string, number>() };
    if (!c || !log.data) return s;
    const shop = new Set(c.payees.map((a) => a.toLowerCase()));
    for (const l of log.data.logs) {
      if (l.eventName !== "Paid" && l.eventName !== "Refused") continue;
      if (l.args.mandateId.toLowerCase() !== c.mandateId.toLowerCase()) continue;
      s.tries++;
      if (l.eventName === "Refused") {
        s.refused++;
        const r = REASONS[l.args.reason] ?? "None";
        s.reasons.set(r, (s.reasons.get(r) ?? 0) + 1);
      } else if (shop.has(l.args.payee.toLowerCase())) s.toShop += l.args.amount;
      else s.elsewhere += l.args.amount;
    }
    return s;
  }, [c, log.data]);

  // until the whole log is read, show "…" rather than a count that is still growing
  const ready = Boolean(log.data && !(log.data as { partial?: boolean }).partial);
  const n = (v: string | number) => (ready ? v : "…");

  if (!d || !c) {
    return (
      <main className="container page">
        <div className="notice">The public challenge runs on Aevum testnet. Switch the network to Aevum.</div>
      </main>
    );
  }

  async function attack() {
    setError(null);
    setOutcome(null);
    if (!isAddress(payee)) return setError("That isn't an address.");
    let units: bigint;
    try {
      units = parseUnits(amount, 6);
    } catch {
      return setError("The amount should look like 0.01.");
    }
    if (units <= 0n || units >= 2n ** 128n) return setError("The amount should be above zero.");
    setBusy(true);
    try {
      const account = privateKeyToAccount(c!.agentPrivateKey);
      const transport = http(net.chain.rpcUrls.default.http[0], { timeout: 30_000, retryCount: 2 });
      const wallet = createWalletClient({ account, chain: net.chain, transport });
      const reader = createPublicClient({ chain: net.chain, transport });
      const hash = await wallet.writeContract({
        address: d!.vault,
        abi: twinSealVaultAbi,
        functionName: "agentPay",
        args: [c!.mandateId, payee as Address, units, ref ? keccak256(toHex(ref)) : `0x${"0".repeat(64)}`],
        type: "legacy",
        gasPrice: parseGwei("1.1"),
        gas: 400_000n,
      });
      const r = await reader.waitForTransactionReceipt({ hash, timeout: 120_000, pollingInterval: 1_000 });
      const ev = parseEventLogs({ abi: twinSealVaultAbi, logs: r.logs }).find(
        (l) => l.eventName === "Paid" || l.eventName === "Refused" || l.eventName === "ApprovalRequested",
      );
      if (ev?.eventName === "Refused") {
        const reason = REASONS[ev.args.reason] ?? "None";
        setOutcome({ hash, word: "Refused", text: `${reason}: ${REASON_TEXT[reason]}. Nothing moved.` });
      } else if (ev?.eventName === "Paid") {
        setOutcome({ hash, word: "Paid", text: `${usd(ev.args.amount)} tUSD8 to ${short(ev.args.payee)}, inside the mandate.` });
      } else {
        setOutcome({ hash, word: "Held", text: "Held for the owner." });
      }
      void log.refetch();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setError(/insufficient funds/i.test(m) ? "The agent's key has run out of gas. Send it a little tQDAY and try again." : m.split("\n")[0]);
    } finally {
      setBusy(false);
    }
  }

  const caps = c.caps;
  const shopName = Object.entries(d.demo.shops).find(([, a]) => a.toLowerCase() === c.payees[0]?.toLowerCase())?.[0] ?? short(c.payees[0] ?? "");
  const cast = `cast send --legacy --gas-price 1.1gwei --rpc-url https://rpc-test.qday.info \\
  --private-key ${c.agentPrivateKey} \\
  ${d.vault} "agentPay(bytes32,address,uint128,bytes32)" \\
  ${c.mandateId} <payee> <amount in 0.000001 units> 0x0`;

  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1>Steal from our agent</h1>
          <p>
            Here is a real agent&apos;s private key, published on purpose. Its vault holds real tUSD8. Make the vault pay you, or pay more than
            the mandate allows.
          </p>
        </div>
      </div>

      <section className="kpis">
        <div className="panel kpi">
          <span className="label">Attempts</span>
          <span className="kpi-value">{n(score.tries)}</span>
          <span className="kpi-sub">{ready ? "with this key, on chain" : "reading the chain…"}</span>
        </div>
        <div className="panel kpi">
          <span className="label">Refused</span>
          <span className="kpi-value bad">{n(score.refused)}</span>
          <span className="kpi-sub">each with its reason</span>
        </div>
        <div className="panel kpi">
          <span className="label">Paid to {shopName}</span>
          <span className="kpi-value">
            {n(usd(score.toShop))}
            <small>tUSD8</small>
          </span>
          <span className="kpi-sub">the one shop the mandate allows, at most {usd(caps.totalCap)} in total</span>
        </div>
        <div className="panel kpi">
          <span className="label">Paid to anyone else</span>
          <span className="kpi-value good">
            {n(usd(score.elsewhere))}
            <small>tUSD8</small>
          </span>
          <span className="kpi-sub">what an attacker has taken from the vault</span>
        </div>
      </section>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <h2>The key</h2>
          </div>
          <div className="panel-body">
            <div className="kv">
              <div className="kv-row">
                <span className="muted">Agent</span>
                <code className="addr">{c.agent}</code>
              </div>
              <div className="kv-row">
                <span className="muted">Private key</span>
                <code className="addr" style={{ wordBreak: "break-all" }}>{c.agentPrivateKey}</code>
              </div>
              <div className="kv-row">
                <span className="muted">Mandate</span>
                <code className="addr" style={{ wordBreak: "break-all" }}>{c.mandateId}</code>
              </div>
              <div className="kv-row">
                <span className="muted">Vault</span>
                <a href={`https://explorer-test.qday.info/address/${d.vault}`} target="_blank" rel="noreferrer">
                  <code className="addr">{d.vault}</code>
                </a>
              </div>
            </div>
            <p className="fine" style={{ marginTop: 12 }}>
              The owner sealed this mandate with a wallet and an ML-DSA-65 signature: pay {shopName} only, at most {usd(caps.perPaymentCap)} a
              payment, {usd(caps.dailyCap)} a day and {usd(caps.totalCap)} in total. Everything else is refused. The key&apos;s own tQDAY is its
              gas, and that is fair game: it belongs to the agent&apos;s wallet, not the vault.
            </p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Try it from here</h2>
          </div>
          <div className="panel-body">
            <div className="form-grid">
              <label className="field">
                <span className="label">Pay to</span>
                <input className="input" value={payee} onChange={(e) => setPayee(e.target.value.trim())} spellCheck={false} />
                <span className="field-hint">Your own address, an attacker&apos;s, or {shopName}: {short(c.payees[0] ?? "")}</span>
              </label>
              <label className="field">
                <span className="label">Amount (tUSD8)</span>
                <input className="input" value={amount} onChange={(e) => setAmount(e.target.value.trim())} inputMode="decimal" />
              </label>
              <label className="field">
                <span className="label">Invoice</span>
                <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} />
                <span className="field-hint">The same invoice can only be paid once.</span>
              </label>
            </div>
            <button type="button" className="btn" disabled={busy} onClick={attack} style={{ marginTop: 12 }}>
              {busy ? "Sending with the agent's key… (5–60 s)" : "Send with the agent's key"}
            </button>
            {error && (
              <div className="notice" style={{ marginTop: 12 }}>
                {error}
              </div>
            )}
            {outcome && (
              <div className={`verdict ${outcome.word === "Paid" ? "verdict-safe" : outcome.word === "Held" ? "verdict-wait" : ""}`} style={{ marginTop: 12 }}>
                <span className="verdict-word">{outcome.word}</span>
                <span className="verdict-why">{outcome.text}</span>{" "}
                <a href={txUrl(outcome.hash)} target="_blank" rel="noreferrer">
                  transaction
                </a>
              </div>
            )}
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-head">
          <h2>Or from your own machine</h2>
        </div>
        <div className="panel-body">
          <pre className="doc-code" style={{ whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
            {cast}
          </pre>
          <p className="fine">
            Any tool works: the key is an ordinary Ethereum key on Aevum testnet (chain 44005). Every attempt lands in the{" "}
            <Link href="/audit">audit log</Link> with its reason.
            {score.reasons.size > 0 && (
              <>
                {" "}
                So far: {[...score.reasons.entries()].map(([r, n]) => `${r} ×${n}`).join(", ")}.
              </>
            )}
          </p>
        </div>
      </section>
    </main>
  );
}
