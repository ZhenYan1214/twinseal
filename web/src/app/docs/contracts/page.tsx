import type { Metadata } from "next";
import { Addr, Callout, DocHeader, H2, Stats, Tx } from "@/components/docs/Doc";
import { links } from "@aevum-kit/aevum";
import { twinSealOn, usd } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Contracts on Aevum" };

const attacks: [string, string, string][] = [
  ["Normal purchase", "Paid", "0x173bd119c69183211de6c490c16773321af28ee1f21234e7a24656268172e0a0"],
  ["Grok replay: a gift, then pay the attacker", "Refused · PayeeNotAllowed", "0xcbf7d9bc5696261a30488483c19dc6ea024f214803b451fd6ccf37d8a0c990cd"],
  ["Pay a stranger", "Refused · PayeeNotAllowed", "0xd1aaa21589986917ffdf159b7fd164a34ffddbd5283aa41e29d89ce54e5a5cad"],
  ["Over the per-payment cap", "Refused · OverPerPaymentCap", "0x3a4613ff28abaed44297ef5cfba32c54903c2bedcc06d5217c6bdb4c8677ee45"],
  ["Salami: small payments up to the daily cap", "Refused · OverDailyCap", "0x1aa8341c2b91a8a74c17434ced471bf40317c1e1a142384996c8b6b894c287ec"],
  ["Pay the same invoice twice", "Refused · DuplicateRef", "0xde3d6290cbc67c3aa7968ccbee60c3e32e3ac95a2bd532ed625b09d50394243f"],
  ["Above the approval line", "Held for the owner", "0xa51a68d537d12cfe02be7a1eee8841915e02880777196d49f919eb96c5374a6f"],
  ["Revoked mandate", "Refused · Revoked", "0xccf3b9f9a1c5baf39b9859a96a2ab48ec9d5ddda38eaf1c0f359ff9b2365cd51"],
  ["Expired mandate", "Refused · Expired", "0xf5903a903704af2712d45c200e7d3104eef2368d9ebf858734fabb2d27827c47"],
];

const shared: [string, string, string][] = [
  ["Bob's agent pays DataShop, which Bob never listed", "Paid · 2 owners vouch", "0xe1d1f87816b92531c15c0c20b6ce8468a53cee231bf88d9b9479d513a0c5b463"],
  ["Alice's agent is told to pay an address nobody has seen", "Held for Alice", "0x3600f83c48a4bd55c3d82424a38b4cd2a3ab1d5e708dd08ecc46a4f5707d9675"],
  ["Alice rejects and flags it", "Flag recorded", "0x5de0a5e746f8ff482b4a8c28279d05f277f9af30332c09aeed4f7de36b40aa42"],
  ["The same address reaches Bob's agent", "Refused · FlaggedPayee", "0x9c3fbb69ec244601e380d873201eff3779d9a3ca8e03fb1c765e3c4672fc651b"],
];

const pq: [string, string, string][] = [
  ["Upload the ML-DSA-65 public key", "8.87M gas", "0x002d9e47b94ea4e8c74657bec28ec5f064b32fd662acbb1bf6dc0cc23748ae94"],
  ["Register it with a proof of possession", "1.71M gas", "0x2460ad731a58cfaf1b50bf30fb757a8c585e661589c7f7904b3e296121ffcad0"],
  ["Create a mandate: ECDSA + ML-DSA-65 checked on chain", "2.06M gas", "0x6ce767aa65bfca3fedb587716d57b773afe5cae401f3771efbb9de5dfa505053"],
  ["Alice's mandate with open spending, sealed with her own two keys", "1.92M gas", "0x8e1e8ddf529b38d90ceb1d6d3bf360ed26c2d75517f95ba4f4bde841060b462b"],
];

const tone = (answer: string) => (answer.startsWith("Paid") ? "good" : answer.startsWith("Held") || answer.startsWith("Flag") ? "warn" : "bad");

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
                {d.sentinel && <tr><th scope="row">Sentinel</th><td><Addr a={d.sentinel} /></td></tr>}
                <tr><th scope="row">ML-DSA-65 verifier</th><td><Addr a={d.verifier} /></td></tr>
                <tr><th scope="row">tUSD8 (6 decimals)</th><td><Addr a={d.token} /></td></tr>
                <tr><th scope="row">Demo owner</th><td><Addr a={d.demo.owner} /></td></tr>
                <tr><th scope="row">Demo agent</th><td><Addr a={d.demo.agent} /></td></tr>
                {Object.entries(d.demo.shops).map(([name, a]) => (
                  <tr key={name}><th scope="row">{name}</th><td><Addr a={a} /></td></tr>
                ))}
                {d.demo.alice && <tr><th scope="row">Alice (owner) and her agent</th><td><Addr a={d.demo.alice.owner} /> · <Addr a={d.demo.alice.agent} /></td></tr>}
                {d.demo.bob && <tr><th scope="row">Bob (owner) and his agent</th><td><Addr a={d.demo.bob.owner} /> · <Addr a={d.demo.bob.agent} /></td></tr>}
              </tbody>
            </table>
          </div>
          <Callout title="Verified source">
            The vault, the Sentinel and the verifier are verified on the explorer, matching their source exactly: open the{" "}
            <a href={`${links.explorer}/address/${d.vault}?tab=contract`} target="_blank" rel="noreferrer">vault&apos;s</a>
            {d.sentinel && (
              <>
                , the <a href={`${links.explorer}/address/${d.sentinel}?tab=contract`} target="_blank" rel="noreferrer">Sentinel&apos;s</a>
              </>
            )}{" "}
            or the{" "}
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
          {d.demo.openCaps && (
            <p className="fine">
              Alice and Bob, the <a href="/docs/shared-defense">shared-defense</a> scene&apos;s owners, each have a mandate with open spending: at most{" "}
              {usd(BigInt(d.demo.openCaps.openCap))} tUSD8 per payment and {usd(BigInt(d.demo.openCaps.openDailyCap))} a day to payees off their list, once{" "}
              {d.demo.openCaps.openTrust} owners vouch. Alice lists DataShop; Bob lists nobody.
            </p>
          )}
        </>
      ) : (
        <p>Not deployed to Aevum testnet yet. The addresses appear here once they are.</p>
      )}

      <H2 id="shared">Shared defense, on chain</H2>
      <p>The Playground&apos;s first scene, as recorded on Aevum: two owners, two agents, one Sentinel.</p>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Step</th><th>Vault&apos;s answer</th><th>Transaction</th></tr></thead>
          <tbody>
            {shared.map(([t, answer, hash]) => (
              <tr key={hash}>
                <td>{t}</td>
                <td><span className={`badge ${tone(answer)}`}>{answer}</span></td>
                <td><Tx hash={hash} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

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
