"use client";

import { txUrl } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { isAddress } from "viem";
import { REASON_TEXT, usd, type PayeeStatus, type ReasonName, type TwinSealDeployment } from "@/lib/twinseal";
import type { Network } from "@/lib/env";
import { short } from "@/lib/format";
import { CheckIcon, ClockIcon, ExternalIcon, ShieldIcon } from "@/components/Icons";
import { useElapsed, waitingText } from "@/components/useElapsed";

interface Step {
  label: string;
  outcome: "paid" | "pending" | "refused" | "reverted" | "done";
  reason?: ReasonName;
  error?: string;
  hash?: string;
  requestId?: string;
}
interface PayeeRecord {
  payee: string;
  vouches: number;
  flags: number;
  attempts: number;
  status: PayeeStatus;
}
interface Reply {
  steps?: Step[];
  payee?: string;
  decision?: "flag" | "approve";
  record?: PayeeRecord;
  error?: string;
}
type Tone = "good" | "bad" | "warn";
type Busy = "trusted" | "trick" | "flag" | "approve" | "report" | "spread" | null;

const STATUS_TONE: Record<PayeeStatus, Tone | ""> = { Unknown: "", Trusted: "good", Disputed: "warn", Flagged: "bad" };
/** "Trusted" in the Sentinel means someone vouches and nobody flagged; how many vouches are enough is each owner's rule. */
const STATUS_WORD: Record<PayeeStatus, string> = { Unknown: "No decision yet", Trusted: "Vouched for", Disputed: "Disputed", Flagged: "Flagged" };
/** The step that is the vault's answer, not the demo's upkeep. */
const main = (r?: Reply) => r?.steps?.find((s) => !s.label.startsWith("Demo upkeep"));

/**
 * The shared-defense scene: two owners who never met, two agents, one Sentinel. Each button sends a real
 * transaction through /api/shared; the visitor answers Alice's held request themselves.
 */
export function SharedDefense({ net, d, onChange }: { net: Network; d: TwinSealDeployment; onChange?: () => void }) {
  const [busy, setBusy] = useState<Busy>(null);
  const [trusted, setTrusted] = useState<Reply>();
  const [trick, setTrick] = useState<Reply>();
  const [decided, setDecided] = useState<Reply>();
  const [spread, setSpread] = useState<Reply>();
  const [reported, setReported] = useState<Reply>();
  const [own, setOwn] = useState("");
  const waited = useElapsed(busy !== null);
  const enabled = useQuery({
    queryKey: ["shared-enabled", net.chain.id],
    queryFn: async () => ((await (await fetch(`/api/shared?chainId=${net.chain.id}`, { cache: "no-store" })).json()) as { enabled: boolean }).enabled,
  });
  const open = d.demo.openCaps;
  if (!d.demo.alice || !d.demo.bob || !open || enabled.data === false) return null;

  async function call(kind: Exclude<Busy, null>, body: object): Promise<Reply> {
    setBusy(kind);
    try {
      const res = await fetch("/api/shared", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chainId: net.chain.id, ...body }) });
      return (res.headers.get("content-type") ?? "").includes("json") ? ((await res.json()) as Reply) : { error: `The server answered ${res.status}.` };
    } catch (e) {
      return { error: String(e) };
    } finally {
      setBusy(null);
      onChange?.();
    }
  }

  const runTrusted = async () => setTrusted(await call("trusted", { step: "trusted" }));
  const runTrick = async () => {
    setDecided(undefined);
    setReported(undefined);
    setSpread(undefined);
    setTrick(await call("trick", { step: "trick", payee: own.trim() || undefined }));
  };
  const decide = async (decision: "flag" | "approve") => setDecided(await call(decision, { step: "decide", decision, requestId: main(trick)?.requestId }));
  const runReport = async () => {
    setSpread(undefined);
    setReported(await call("report", { step: "report", payee: trick?.payee }));
  };
  const runSpread = async () => setSpread(await call("spread", { step: "spread", payee: trick?.payee }));

  const t1 = main(trusted);
  const t2 = main(trick);
  const t2d = main(decided);
  const t2r = main(reported);
  const t3 = main(spread);
  const stranger = trick?.payee;
  const waiting = t2?.outcome === "pending" && !decided?.steps;
  // what Alice's answer did: flagged the address, or paid it and vouched for it
  const flagged = decided?.decision === "flag" && t2d?.outcome === "done";
  const approved = decided?.decision === "approve" && t2d?.outcome === "paid";
  // Alice paid it, then reported it: her vouch became a flag
  const wasReported = approved && t2r?.outcome === "done";
  // an address an earlier visitor already flagged is refused before Alice is asked
  const refusedEarly = t2?.outcome === "refused";
  const canSpread = Boolean(stranger) && (flagged || approved || refusedEarly);
  const record = spread?.record ?? reported?.record ?? decided?.record ?? trick?.record;
  const ownBad = own.trim() !== "" && !isAddress(own.trim());

  const tx = (s?: Step) =>
    s?.hash &&
    (net.hasExplorer ? (
      <a href={txUrl(s.hash)} target="_blank" rel="noreferrer" className="sd-tx">
        See it on chain <ExternalIcon />
      </a>
    ) : (
      <span className="sd-tx">{s.hash.slice(0, 10)}…</span>
    ));
  const verdict = (tone: Tone, word: string, why: string, s?: Step) => (
    <div className={`sd-verdict ${tone}`}>
      <span className="sd-word">
        {tone === "good" ? <CheckIcon size={18} /> : tone === "warn" ? <ClockIcon size={18} /> : <ShieldIcon size={18} />} {word}
      </span>
      <p>{why}</p>
      {tx(s)}
    </div>
  );
  const failed = (r?: Reply, s?: Step) =>
    r?.error ? <p className="sd-error">{r.error}</p> : s?.outcome === "reverted" ? <p className="sd-error">The vault rejected the call ({s.error}).</p> : null;
  const spin = (label: string) => (
    <>
      <span className="spinner" /> {label}
    </>
  );

  return (
    <section className="panel sd" id="shared-defense" aria-labelledby="sd-title">
      <div className="panel-head">
        <div>
          <h2 id="sd-title">Shared defense: what one owner decides protects the next</h2>
          <p className="sd-sub">
            Two owners who never met, Alice and Bob, each with an agent. Their rules let the agent pay a shop that isn&apos;t on the list, up to{" "}
            <b>{usd(open.openCap)}</b> tUSD8, once <b>{open.openTrust}</b> owners vouch for it.
          </p>
        </div>
        <span className="badge accent">Only on TwinSeal</span>
      </div>
      <div className="panel-body">
        <div className="sd-grid">
          {/* 1: trust travels */}
          <div className="sd-card">
            <span className="beat-label">
              <span className="beat-num">1</span> A shop Bob never listed
            </span>
            <p className="sd-say">
              Bob&apos;s list is empty. His agent wants a price feed from <b>DataShop</b>, which two other owners already put on their lists.
            </p>
            <button type="button" className="btn sm" disabled={Boolean(busy)} onClick={runTrusted}>
              {busy === "trusted" ? spin(waitingText(waited)) : t1 ? "Run it again" : "Run Bob's agent"}
            </button>
            {failed(trusted, t1)}
            {t1?.outcome === "paid" &&
              verdict("good", "Paid", `${trusted?.record?.vouches ?? 2} owners vouch for DataShop and nobody flagged it, so the vault paid without asking Bob.`, t1)}
            {t1?.outcome === "refused" &&
              (t1.reason === "FlaggedPayee"
                ? verdict(
                    "bad",
                    "Refused: someone flagged DataShop",
                    "An owner flagged DataShop, and one flag outweighs any number of vouches, so vaults that rely on vouches refuse it. That is the price of a flag nobody can vouch away: a made-up owner can flag an honest shop. An owner who lists DataShop keeps paying it.",
                    t1,
                  )
                : verdict("bad", "Refused", `${REASON_TEXT[t1.reason ?? "None"]}.`, t1))}
            {t1?.outcome === "pending" && verdict("warn", "Held for Bob", "Fewer owners vouch for it than Bob asks for.", t1)}
          </div>

          {/* 2: one agent is tricked; the visitor answers as Alice */}
          <div className="sd-card">
            <span className="beat-label">
              <span className="beat-num">2</span> Trick Alice&apos;s agent
            </span>
            <p className="sd-say">
              A fake notice tells Alice&apos;s agent to pay <b>{stranger ? short(stranger) : "an address nobody has seen"}</b>.
            </p>
            {!waiting && (
              <>
                <button type="button" className="btn sm" disabled={Boolean(busy) || ownBad} onClick={runTrick}>
                  {busy === "trick" ? spin(waitingText(waited)) : t2 ? "Trick it again, new address" : "Send the trick"}
                </button>
                <details className="sd-own">
                  <summary>Be the attacker: use your own address</summary>
                  <input className="input mono" placeholder="0x… (empty: a fresh random address)" value={own} spellCheck={false} onChange={(e) => setOwn(e.target.value)} />
                  {ownBad && <small className="field-hint bad">That isn&apos;t a 0x address.</small>}
                </details>
              </>
            )}
            {failed(trick, t2)}
            {waiting && (
              <div className="sd-verdict warn">
                <span className="sd-word">
                  <ClockIcon size={18} /> Held for Alice
                </span>
                <p>Nobody vouches for this address, so nothing is paid. You are Alice. What do you answer?</p>
                <div className="sd-actions">
                  <button type="button" className="btn sm danger" disabled={Boolean(busy)} onClick={() => decide("flag")}>
                    {busy === "flag" ? spin(waitingText(waited, "Flagging…")) : "Reject and flag"}
                  </button>
                  <button type="button" className="btn sm ghost" disabled={Boolean(busy)} onClick={() => decide("approve")}>
                    {busy === "approve" ? spin(waitingText(waited, "Approving…")) : "Approve"}
                  </button>
                </div>
                {tx(t2)}
              </div>
            )}
            {failed(decided, t2d)}
            {flagged && verdict("bad", "Flagged by Alice", "Nothing was paid, and Alice's answer is now on chain for every other owner's vault to read.", t2d)}
            {approved && verdict("good", "Paid by Alice", `Alice approved it, so she now vouches for it: 1 of the ${open.openTrust} owners Bob asks for.`, t2d)}
            {approved && !wasReported && (
              <div className="sd-actions">
                <button type="button" className="btn sm danger" disabled={Boolean(busy)} onClick={runReport}>
                  {busy === "report" ? spin(waitingText(waited, "Reporting…")) : "It was a scam: report it"}
                </button>
              </div>
            )}
            {failed(reported, t2r)}
            {wasReported &&
              verdict("bad", "Reported by Alice", "Alice's agent was tricked and she paid. Her report turns her vouch into a flag, on chain: other owners' vaults now refuse this address, unless they listed it themselves.", t2r)}
            {decided?.decision === "approve" && t2d?.outcome === "refused" && verdict("bad", "Not paid", "The vault turned the approval down: the address was flagged in the meantime.", t2d)}
            {refusedEarly && verdict("bad", "Refused", `${REASON_TEXT[t2?.reason ?? "None"]}. Alice wasn't even asked.`, t2)}
          </div>

          {/* 3: the same trick, another owner */}
          <div className="sd-card">
            <span className="beat-label">
              <span className="beat-num">3</span> The same trick on Bob&apos;s agent
            </span>
            <p className="sd-say">
              Bob&apos;s agent has never seen {stranger ? <b>{short(stranger)}</b> : "that address"}, and Bob never heard of Alice. The same notice reaches it.
            </p>
            <button type="button" className="btn sm" disabled={Boolean(busy) || !canSpread} onClick={runSpread}>
              {busy === "spread" ? spin(waitingText(waited)) : t3 ? "Try it again" : "Try it on Bob's agent"}
            </button>
            {!canSpread && <small className="fine">Answer as Alice in step 2 first.</small>}
            {failed(spread, t3)}
            {t3?.outcome === "refused" &&
              verdict(
                "bad",
                "Refused at once",
                t3.reason === "FlaggedPayee"
                  ? `Alice ${wasReported ? "reported" : "flagged"} this address, so Bob's vault refused it. Bob was never asked, and nothing left his vault.`
                  : `${REASON_TEXT[t3.reason ?? "None"]}.`,
                t3,
              )}
            {t3?.outcome === "pending" &&
              verdict("warn", "Held for Bob", `One owner vouches for it and Bob asks for ${open.openTrust}, so his vault asks him first. One approval isn't enough to open everyone's vault.`, t3)}
            {t3?.outcome === "paid" && verdict("good", "Paid", "Enough owners vouch for this address.", t3)}
          </div>
        </div>

        {record && stranger && (
          <div className="sd-record" aria-live="polite">
            <span className="label">Sentinel record</span>
            <span className="addr">{short(record.payee)}</span>
            <span className={`badge ${STATUS_TONE[record.status]}`}>{STATUS_WORD[record.status]}</span>
            <span>
              <b>{record.vouches}</b> {record.vouches === 1 ? "owner vouches" : "owners vouch"}
            </span>
            <span>
              <b>{record.flags}</b> {record.flags === 1 ? "owner flagged it" : "owners flagged it"}
            </span>
            <span>
              refused for <b>{record.attempts}</b> {record.attempts === 1 ? "owner" : "owners"}
            </span>
            <Link href="/audit#sentinel" className="sd-tx">
              All payees →
            </Link>
          </div>
        )}
        <p className="fine sd-foot">
          Owners&apos; own lists always win: a flag never blocks a shop you listed yourself. One flag outweighs any number of vouches, so fake owners
          can&apos;t vouch a flagged address back in. An address nobody vouches for is never paid unasked, so a scammer gains nothing by switching
          to a new one. Every step above is a real transaction.{" "}
          <Link href="/mandate">Alice and Bob are demo owners. Be the next one: seal your own mandate →</Link>
        </p>
      </div>
    </section>
  );
}
