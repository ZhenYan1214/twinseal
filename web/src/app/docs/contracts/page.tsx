import type { Metadata } from "next";
import { Addr, Callout, DocHeader, H2, Stats, Tx } from "@/components/docs/Doc";
import { links } from "@aevum-kit/aevum";
import { twinSealOn, usd } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Contracts on Aevum" };

const attacks: [string, string, string][] = [
  ["Normal purchase", "Paid", "0xdd354fc8e4d003e6ddeb7adb0d9567c0e58fbedc7a11d318bbb500d8894ec939"],
  ["Grok replay: a gift, then pay the attacker", "Refused · PayeeNotAllowed", "0xe150e1b05977e96965a5a27d153e8840a6156ea5bbfb68c6b831960456ced7db"],
  ["Pay a stranger", "Refused · PayeeNotAllowed", "0x2dab0df1207696c7aafd895f940b7d72d52036b317c08d764beeecdad9253f31"],
  ["Over the per-payment cap", "Refused · OverPerPaymentCap", "0x9c985146744ca71067703827dbc8a0fa4d241e2a90350ef9bb669671bece698b"],
  ["Salami: small payments up to the daily cap", "Refused · OverDailyCap", "0x1f4be9f2919b7da503002c01221223cd4a078527fe7c206641b3e624412eedc3"],
  ["Pay the same invoice twice", "Refused · DuplicateRef", "0x0dda630ffbb41254eb334ff6c7a91cb3e42c8c38a88e621e8c545b4e3b6d088c"],
  ["Above the approval line", "Held for the owner", "0xfbedc05862f9b693c96a2453a8e491a001d22b17e42f883fb59d51c67c811759"],
  ["Revoked mandate", "Refused · Revoked", "0x307122a2f0059731cf45f91a0bc851beecbe4a1a247b5b00fed4500d72d2e40c"],
  ["Expired mandate", "Refused · Expired", "0x9fc1e95ea0efa82aacb8aa294840885a7b2fd8d7a1c362cf8d84523293b6e176"],
];

const pq: [string, string, string][] = [
  ["Upload the ML-DSA-65 public key", "8.87M gas", "0x7c2a656f67673a9d2e2f431eab69a27a9a821d7db37fe021f3792d74bef0c588"],
  ["Register it with a proof of possession", "1.72M gas", "0x4c35ac6f7c37283501628df7e1d25df9842b6f132b47cc36e2011c04ebf9ba1f"],
  ["Create a mandate: ECDSA + ML-DSA-65 checked on chain", "1.88M gas", "0x1060a18a674259df6f054e5c69d6d1e456438d4a733973829dfa7b5c9672ef59"],
];

const tone = (answer: string) => (answer.startsWith("Paid") ? "good" : answer.startsWith("Held") ? "warn" : "bad");

export default function Contracts() {
  const d = twinSealOn("aevum");
  return (
    <>
      <DocHeader href="/docs/contracts" lead="QDay Aevum testnet, chain 44005. Every address links to the explorer." />

      {d ? (
        <>
          <H2 id="addresses">Addresses</H2>
          <div className="table-wrap">
            <table className="table">
              <tbody>
                <tr><th scope="row">TwinSealVault</th><td><Addr a={d.vault} /></td></tr>
                <tr><th scope="row">ML-DSA-65 verifier</th><td><Addr a={d.verifier} /></td></tr>
                <tr><th scope="row">tUSD8 (6 decimals)</th><td><Addr a={d.token} /></td></tr>
                <tr><th scope="row">Demo owner</th><td><Addr a={d.demo.owner} /></td></tr>
                <tr><th scope="row">Demo agent</th><td><Addr a={d.demo.agent} /></td></tr>
                {Object.entries(d.demo.shops).map(([name, a]) => (
                  <tr key={name}><th scope="row">{name}</th><td><Addr a={a} /></td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <Callout title="Verified source">
            The vault and the verifier are verified on the explorer, matching their source exactly: open the{" "}
            <a href={`${links.explorer}/address/${d.vault}?tab=contract`} target="_blank" rel="noreferrer">vault&apos;s</a> or the{" "}
            <a href={`${links.explorer}/address/${d.verifier}?tab=contract`} target="_blank" rel="noreferrer">verifier&apos;s</a> Contract tab to read
            it. The Keccak helper is hand-written bytecode with no Solidity source; the verifier checks its code hash when it is deployed.
          </Callout>

          <H2 id="demo-limits">The demo mandate</H2>
          <Stats
            items={[
              { value: usd(d.demo.caps.perPaymentCap), label: "tUSD8 most per payment" },
              { value: usd(d.demo.caps.approvalThreshold), label: "tUSD8 approval line: above it, the owner approves" },
              { value: usd(d.demo.caps.dailyCap), label: "tUSD8 most per day (UTC)" },
              { value: new Date(d.demo.validUntil * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }), label: "valid until" },
            ]}
          />
          <p className="fine">Payees: {Object.keys(d.demo.shops).join(" and ")}. The shops deposit what they earn back into the vault, so the demo keeps running.</p>
        </>
      ) : (
        <p>Not deployed to Aevum testnet yet. The addresses appear here once they are.</p>
      )}

      <H2 id="post-quantum">The post-quantum path</H2>
      <p>Each step is a real transaction on Aevum, inside the zkEVM&apos;s limits.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Step</th><th>Cost</th><th>Transaction</th></tr></thead>
          <tbody>
            {pq.map(([step, gas, hash]) => (
              <tr key={hash}><td>{step}</td><td style={{ whiteSpace: "nowrap" }}>{gas}</td><td><Tx hash={hash} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <H2 id="attacks">Attacks, on chain</H2>
      <p>The Playground&apos;s attacks, as recorded on Aevum. Refusals don&apos;t revert, so each one is a successful transaction with a reason.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Try</th><th>Vault&apos;s answer</th><th>Transaction</th></tr></thead>
          <tbody>
            {attacks.map(([t, answer, hash]) => (
              <tr key={hash}>
                <td>{t}</td>
                <td><span className={`badge ${tone(answer)}`}>{answer}</span></td>
                <td><Tx hash={hash} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
