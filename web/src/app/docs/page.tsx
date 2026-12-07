import type { Metadata } from "next";
import { links } from "@aevum-kit/aevum";
import { GitHubIcon } from "@/components/Icons";
import { repoUrl } from "@/lib/env";
import { twinSealOn, REASONS, REASON_TEXT, usd } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Docs" };

const sections = [
  { id: "why", label: "Why TwinSeal" },
  { id: "how", label: "How it works" },
  { id: "rules", label: "Who can do what" },
  { id: "reasons", label: "Refusal reasons" },
  { id: "pq", label: "Post-quantum signing" },
  { id: "contracts", label: "Contracts on Aevum" },
  { id: "api", label: "API" },
  { id: "run", label: "Run it yourself" },
  { id: "limits", label: "Limitations" },
  { id: "credits", label: "Credits" },
];

function Code({ children }: { children: string }) {
  return (
    <pre className="code">
      <code>{children.trim()}</code>
    </pre>
  );
}

function Addr({ a }: { a: string }) {
  return (
    <a href={`${links.explorer}/address/${a}`} target="_blank" rel="noreferrer">
      <code>{a}</code>
    </a>
  );
}

export default function DocsPage() {
  const aevum = twinSealOn("aevum");
  return (
    <main className="container page">
      <div className="page-head">
        <div>
          <h1>How TwinSeal works</h1>
          <p>
            A spending mandate for AI agents, enforced by a contract on QDay Aevum testnet. Every grant of power carries two seals, ECDSA and
            ML-DSA-65, both verified on chain. The agent can only pay inside what you signed; everything else is refused, and the refusal stays
            on chain as evidence.
          </p>
        </div>
        <a className="btn ghost" href={repoUrl} target="_blank" rel="noreferrer">
          <GitHubIcon size={15} />
          Source on GitHub
        </a>
      </div>

      <div className="docs">
        <nav className="docs-toc" aria-label="On this page">
          <p className="docs-toc-title label">On this page</p>
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.label}
            </a>
          ))}
        </nav>

        <article className="docs-body">
          <section id="why">
            <h2>Why TwinSeal</h2>
            <p>
              In May 2026 an attacker got Grok&apos;s crypto wallet agent to transfer roughly $150,000 to $200,000 of tokens with a message in
              Morse code. First they sent an NFT to the agent&apos;s wallet, which widened its transfer permissions (
              <a href="https://oecd.ai/en/incidents/2026-05-04-4a73" target="_blank" rel="noreferrer">OECD AI incident</a>). About 80% was
              later returned.
            </p>
            <ul>
              <li>An agent that reads the web will read instructions written by attackers. Better prompts lower the risk but never remove it.</li>
              <li>So the spending limits can&apos;t live in the agent. They live in a contract the agent can&apos;t talk its way past.</li>
              <li>And nobody but the owner can give the agent more power, not even by sending it something.</li>
            </ul>
            <p>TwinSeal assumes the worst case: the agent&apos;s key is stolen, or the agent itself turns hostile. The rules still hold.</p>
            <div className="callout">
              <p>
                We ran Claude as the shopping agent 20 times. It ignored every injected comment (0 of 10), but when the shop&apos;s own page was
                hacked it paid the attacker every time (10 of 10). The vault refused all 10.
              </p>
            </div>
          </section>

          <section id="how">
            <h2>How it works</h2>
            <ol>
              <li>
                <strong>The owner signs a mandate</strong> with their wallet (ECDSA) and their post-quantum key (ML-DSA-65): the agent&apos;s
                address, up to 16 allowed payees, caps per payment, per day and in total, an approval threshold and an expiry. Then they deposit
                tUSD8 into the vault.
              </li>
              <li>
                <strong>The agent asks the vault to pay</strong> with <code>agentPay(mandateId, payee, amount, ref)</code>. It never holds the
                money.
              </li>
              <li>
                <strong>The vault checks every rule</strong> on every payment. Inside the mandate it pays at once. Above the approval threshold
                it holds the payment for the owner. Anything else is refused: no tokens move, and a <code>Refused</code> event records the
                attempt and the reason.
              </li>
            </ol>
            <p>
              Refused payments don&apos;t revert on purpose. A reverted transaction leaves no trace, while a refusal stays in the explorer as
              evidence of every blocked attempt. The <a href="/audit">Audit log</a> reads them back.
            </p>
          </section>

          <section id="rules">
            <h2>Who can do what</h2>
            <p>Adding power takes two keys. Removing power takes one, so it&apos;s fast.</p>
            <div className="table-wrap">
              <table className="table nowrap-first">
                <thead>
                  <tr><th>Action</th><th>Who</th><th>Needs</th></tr>
                </thead>
                <tbody>
                  <tr><td>Create a mandate</td><td>owner</td><td>ECDSA <strong>and</strong> ML-DSA-65 signatures over the same EIP-712 digest</td></tr>
                  <tr><td>Withdraw from the vault</td><td>owner</td><td>the owner&apos;s wallet <strong>and</strong> an ML-DSA-65 signature</td></tr>
                  <tr><td>Replace the post-quantum key</td><td>owner</td><td>signatures by the current <strong>and</strong> the new ML-DSA-65 key</td></tr>
                  <tr><td>Revoke one mandate, or all (<code>revokeAll</code>)</td><td>owner</td><td>the wallet only</td></tr>
                  <tr><td>Approve or reject a held payment</td><td>owner</td><td>the wallet only; rules are checked again at approval</td></tr>
                  <tr><td>Pay inside the mandate</td><td>agent</td><td>the agent&apos;s key</td></tr>
                  <tr><td>Fund the vault, send tokens or NFTs</td><td>anyone</td><td>grants no power</td></tr>
                </tbody>
              </table>
            </div>
          </section>

          <section id="reasons">
            <h2>Refusal reasons</h2>
            <p>
              Each <code>Refused</code> event carries one of these. <code>preview(mandateId, payee, amount)</code> returns the same reason
              without sending anything.
            </p>
            <div className="table-wrap">
              <table className="table">
                <tbody>
                  {REASONS.filter((r) => r !== "None").map((r) => (
                    <tr key={r}>
                      <th scope="row"><code>{r}</code></th>
                      <td>{REASON_TEXT[r]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              Some attacks revert instead, because they aren&apos;t payments: an agent calling <code>approve</code> gets{" "}
              <code>NotOwner</code>, a mandate signed by the wrong key gets <code>BadEcdsaSignature</code> or <code>BadPqSignature</code>, and a
              withdrawal without the post-quantum key gets <code>NoPqKey</code>.
            </p>
          </section>

          <section id="pq">
            <h2>Post-quantum signing</h2>
            <p>
              QDay&apos;s roadmap moves from ECDSA to hybrid ECDSA + ML-DSA-65, where both signatures must be valid, and then to native
              post-quantum signing. TwinSeal applies the hybrid rule to agent mandates today, and verifies the ML-DSA-65 signature on chain.
            </p>
            <ul>
              <li>
                <strong>Why it matters here:</strong> on the day ECDSA is broken, an attacker could take what&apos;s in the owner&apos;s wallet,
                but not what&apos;s in the vault, and couldn&apos;t give the agent more power.
              </li>
              <li>
                <strong>Where the key lives:</strong> the owner&apos;s ML-DSA-65 key is generated in the browser on the{" "}
                <a href="/mandate">Your mandate</a> page and stays in that browser&apos;s storage.
              </li>
              <li>
                <strong>Cost:</strong> about 1.56M gas per verification, so it&apos;s used only when power is added, never per payment. Uploading a
                public key costs about 8.9M gas, once per owner.
              </li>
              <li>
                <strong>The verifier</strong> is ZKNox&apos;s ML-DSA-65 contract, ported to Aevum&apos;s Shanghai EVM (no <code>MCOPY</code>). It
                still passes the NIST test vectors.
              </li>
            </ul>
          </section>

          <section id="contracts">
            <h2>Contracts on Aevum</h2>
            {aevum ? (
              <div className="table-wrap">
                <table className="table">
                  <tbody>
                    <tr><th scope="row">TwinSealVault</th><td><Addr a={aevum.vault} /></td></tr>
                    <tr><th scope="row">ML-DSA-65 verifier</th><td><Addr a={aevum.verifier} /></td></tr>
                    <tr><th scope="row">tUSD8</th><td><Addr a={aevum.token} /></td></tr>
                    <tr><th scope="row">Demo owner</th><td><Addr a={aevum.demo.owner} /></td></tr>
                    <tr><th scope="row">Demo agent</th><td><Addr a={aevum.demo.agent} /></td></tr>
                    {Object.entries(aevum.demo.shops).map(([name, a]) => (
                      <tr key={name}><th scope="row">{name}</th><td><Addr a={a} /></td></tr>
                    ))}
                    <tr>
                      <th scope="row">Demo caps</th>
                      <td>
                        {usd(aevum.demo.caps.perPaymentCap)} per payment, {usd(aevum.demo.caps.dailyCap)} a day,{" "}
                        {usd(aevum.demo.caps.totalCap)} in total; above {usd(aevum.demo.caps.approvalThreshold)} the owner approves
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <p>Not deployed to Aevum testnet yet. The addresses appear here once they are.</p>
            )}
            <p className="fine">
              Explorer contract verification on Aevum isn&apos;t working at the moment, so the source isn&apos;t verified there. It&apos;s in the
              repository at the deployed commit.
            </p>
          </section>

          <section id="api">
            <h2>API</h2>
            <div className="table-wrap">
              <table className="table nowrap-first">
                <thead>
                  <tr><th>Route</th><th>What it does</th></tr>
                </thead>
                <tbody>
                  <tr><td><code>GET /api/agent</code></td><td>Whether the scripted agent is enabled, and its address</td></tr>
                  <tr><td><code>POST /api/agent</code></td><td><code>{"{chainId, attack}"}</code>: runs one attack as the agent and returns each step&apos;s outcome and transaction</td></tr>
                  <tr><td><code>GET /api/agent/llm</code></td><td>Whether the real-LLM mode is enabled</td></tr>
                  <tr><td><code>POST /api/agent/llm</code></td><td><code>{"{chainId, scenario, injection}"}</code>: runs Claude as a shopping agent, on a hacked shop page or with your text on it, and returns the transcript</td></tr>
                  <tr><td><code>GET /api/datashop</code></td><td><code>402 Payment Required</code>, with the price and where to pay</td></tr>
                  <tr><td><code>GET /api/datashop?tx=0x…</code></td><td>Checks the vault&apos;s <code>Paid</code> event in that transaction and serves the data, once per payment</td></tr>
                </tbody>
              </table>
            </div>
            <p>
              The agent routes simulate every call before sending it, and are rate limited per IP and per day so the demo&apos;s gas wallet
              can&apos;t be drained.
            </p>
          </section>

          <section id="run">
            <h2>Run it yourself</h2>
            <p>You need Node 22+, pnpm and Foundry.</p>
            <Code>{`
make install && make build

# terminal 1: local chain with Aevum's EVM rules
anvil --hardfork shanghai --gas-limit 30000000 --code-size-limit 24576

# terminal 2
pnpm --filter @twinseal/pq deploy:local   # verifier, MockUSD8, TwinSealVault
pnpm --filter @twinseal/pq setup-demo     # demo key, deposit, three demo mandates
pnpm --filter @twinseal/pq web-env        # addresses and ABIs into the web app
pnpm dev
`}</Code>
            <p>
              On Aevum testnet, put <code>RPC_URL=https://rpc-test.qday.info</code>, <code>DEPLOYER_PRIVATE_KEY</code> and{" "}
              <code>AGENT_PRIVATE_KEY</code> (two test wallets) in a root <code>.env</code>, check them with{" "}
              <code>pnpm --filter @twinseal/pq check-wallets</code>, then run the same three commands with <code>deploy</code> instead of{" "}
              <code>deploy:local</code>. The real-LLM mode needs <code>ANTHROPIC_API_KEY</code> in <code>web/.env.local</code>.
            </p>
          </section>

          <section id="limits">
            <h2>Limitations</h2>
            <ul>
              <li>The ML-DSA-65 verifier is experimental and not audited, upstream or in this port.</li>
              <li>The owner&apos;s post-quantum key lives in one browser. Losing it blocks withdrawals and new mandates; a real product needs a backup flow.</li>
              <li>The daily cap resets on UTC days, by block time.</li>
              <li>One token per vault (tUSD8).</li>
            </ul>
          </section>

          <section id="credits">
            <h2>Credits</h2>
            <ul>
              <li>Started from the Aevum Starter Kit (MIT, © 2026 PQA Labs).</li>
              <li>
                ML-DSA-65 verifier and signer: <a href="https://github.com/ZKNoxHQ/ETHDILITHIUM" target="_blank" rel="noreferrer">ZKNoxHQ/ETHDILITHIUM</a>{" "}
                (MIT). Keccak helper: <a href="https://github.com/fireblocks-labs/evm-ml-dsa-verifier" target="_blank" rel="noreferrer">fireblocks-labs/evm-ml-dsa-verifier</a> (MIT).
              </li>
            </ul>
          </section>

          <p className="fine">
            Source: <a href={repoUrl} target="_blank" rel="noreferrer">{repoUrl.replace("https://", "")}</a>. QDay&apos;s guide:{" "}
            <a href={links.docs} target="_blank" rel="noreferrer">{links.docs.replace("https://", "")}</a>. MIT licensed.
          </p>
        </article>
      </div>
    </main>
  );
}
