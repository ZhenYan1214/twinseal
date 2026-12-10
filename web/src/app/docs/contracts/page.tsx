import type { Metadata } from "next";
import { Addr, Callout, DocHeader, H2, Stats, Tx } from "@/components/docs/Doc";
import { links } from "@aevum-kit/aevum";
import { twinSealOn, usd } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Contracts on Aevum" };

const attacks: [string, string, string][] = [
  ["Normal purchase", "Paid", "0x5ff23360f4c34fc89ee725c479335e24fef3a2d7b1f54409bf1f47c08e2dec4e"],
  ["Grok replay: a gift, then pay the attacker", "Refused · PayeeNotAllowed", "0x10cfcdf2ee7fca645e3dea57f8702e7a3e14e9465e35abcafaba4cc7f19cc864"],
  ["Pay a stranger", "Refused · PayeeNotAllowed", "0x052ae16831f3802b54cc1897a745f2ddda06ba50b0ce7ab0a9a024ed0f5fc0e3"],
  ["Over the per-payment cap", "Refused · OverPerPaymentCap", "0x966bd453a7fa76d16b4d55909da31774d4385e697da1d3949f5c848708838000"],
  ["Salami: small payments up to the daily cap", "Refused · OverDailyCap", "0x94107a8807d64cbdfd0f054db39b676377504839029a6944bc3f609606d993e5"],
  ["Pay the same invoice twice", "Refused · DuplicateRef", "0x354e4c740e2e8ddc4cfc2ee91fe740222d63cd83d92ac84186f8e139590f5680"],
  ["Above the approval line", "Held for the owner", "0xc2a04f0ee06700f50f6d8eb13649524d7a7e243003d6c741f734a9ebb386b07d"],
  ["Revoked mandate", "Refused · Revoked", "0x2cd189eaab05e4b63eab90c649a2ada161acdeb806a82a053f5aa7ec8a74966b"],
  ["Expired mandate", "Refused · Expired", "0x11f27b4209d1ee4edd0a891193fd8d6596004dc49a833b2e85434669d1c66035"],
];

const shared: [string, string, string][] = [
  ["Bob's agent pays DataShop, which Bob never listed", "Paid · 2 owners vouch", "0x42a4463bf1df54fe2e00857f5bda7fde71550cf19e74022927129a42db5e8c6c"],
  ["Alice's agent is told to pay an address nobody has seen", "Held for Alice", "0xaec79d42b59661c6daf1aff8b651d904d30c6a7b08524fd059f87266bccb4238"],
  ["Alice rejects and flags it", "Flag recorded", "0xf55bbc3f51906c5ef3cb1240aa6b78ba24d296195d30737797114b3b00f56582"],
  ["The same address reaches Bob's agent", "Refused · FlaggedPayee", "0x36b27cdd23c6d16e3dbdbe7bff402cad48ddb96d7443d14b3a1f149d27911e11"],
  ["Another new address: Alice approves it, so her vault pays it", "Paid · Alice vouches", "0x0039e13547d9c02145f2339133838e7040ca333b440b06f80fce8afaf3f81e00"],
  ["She finds out it was a scam and reports it (flagPayee)", "Her vouch becomes a flag", "0xc12e29803f38e7d5f3e9b3400f7d7840f76475711f4976e2ac6d5658e377b276"],
  ["That address reaches Bob's agent", "Refused · FlaggedPayee", "0x60fae96667594e4396c17a10c03168d8ac2b8915979388063fd4280e25c48bdb"],
];

const pq: [string, string, string][] = [
  ["Upload the ML-DSA-65 public key", "8.87M gas", "0xd701ce45a72ec0a951b6346c3cc99e9436ec3962ab924014bfd0a6d6c0b877b8"],
  ["Register it with a proof of possession", "1.72M gas", "0xed504e0f8fa5d45461bac02f83df1b6ed4674505eb75ce70821cc58da95ef296"],
  ["Create a mandate: ECDSA + ML-DSA-65 checked on chain", "2.06M gas", "0x32c5a04fcf2e49e437cfcc5afbb325e3619c975f6640521b4fac22407cf3504f"],
  ["Alice's mandate with open spending, sealed with her own two keys", "1.92M gas", "0x485dcc41d515026b25a3fa124374135fe9fdf731514eb1dd4c47dd8b8cc5b680"],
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
