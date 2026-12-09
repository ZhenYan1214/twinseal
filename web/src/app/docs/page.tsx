import type { Metadata } from "next";
import { links } from "@aevum-kit/aevum";
import { GitHubIcon } from "@/components/Icons";
import { repoUrl } from "@/lib/env";
import { twinSealOn, REASONS, REASON_TEXT, usd } from "@/lib/twinseal";

export const metadata: Metadata = { title: "Docs" };

const sections = [
  { id: "why", label: "Why TwinSeal" },
  { id: "fit", label: "Who it's for" },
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
              In May 2026 an attacker drained roughly $150,000 to $200,000 of tokens from Grok&apos;s Bankr wallet. First they sent an NFT to
              the wallet, and holding it unlocked bigger transfers. Then a post asked Grok to translate some Morse code; its reply spelled out a
              transfer order and tagged Bankr&apos;s bot, which carried it out (
              <a href="https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection" target="_blank" rel="noreferrer">Cointelegraph</a>, 
              <a href="https://oecd.ai/en/incidents/2026-05-04-4a73" target="_blank" rel="noreferrer">OECD</a>). About 80% was later returned.
            </p>
            <ul>
              <li>An agent that reads the web will read instructions written by attackers. Better prompts lower the risk but never remove it.</li>
              <li>So the spending limits can&apos;t live in the agent. They live in a contract the agent can&apos;t talk its way past.</li>
              <li>And nobody but the owner can give the agent more power, not even by sending it something.</li>
            </ul>
            <p>TwinSeal assumes the worst case: the agent&apos;s key is stolen, or the agent itself turns hostile. The rules still hold.</p>
            <p>Mistakes cost as much as attacks. What a mandate would have done in the cases so far:</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Incident</th>
                    <th>What happened</th>
                    <th>With a mandate</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Grok and Bankr, May 2026</td>
                    <td>A gifted NFT raised the agent&apos;s limits; a post sent about $150–200k to the attacker</td>
                    <td>Refused: not a listed payee. Gifts grant nothing</td>
                  </tr>
                  <tr>
                    <td>
                      Lobstar Wilde, Feb 2026 (
                      <a href="https://cointelegraph.com/news/openai-employee-s-ai-agent-accidentally-sent-442k-to-beggar" target="_blank" rel="noreferrer">
                        Cointelegraph
                      </a>
                      )
                    </td>
                    <td>An agent sent a stranger 1,000× what it meant to, about $250–442k</td>
                    <td>Refused: not a listed payee. The per-payment cap stops a 1,000× slip</td>
                  </tr>
                  <tr>
                    <td>A stolen agent key</td>
                    <td>Whoever has it spends like the agent</td>
                    <td>Listed payees only, inside the caps, until revoked</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              What a mandate wouldn&apos;t change: a bad purchase from a listed payee inside the caps. That&apos;s why it suits agents that pay known
              vendors, with small caps.
            </p>
            <div className="callout">
              <p>
                We ran Claude (Opus 5.5) as the purchasing agent 20 times, on a local chain. It ignored every injected comment (0 of 10), but when the shop&apos;s own page was
                hacked it paid the attacker every time (10 of 10). The vault refused all 10.
              </p>
            </div>
          </section>

          <section id="fit">
            <h2>Who it&apos;s for</h2>
            <p>
              TwinSeal limits <em>where</em> an agent&apos;s money can go and <em>how much</em>. It can&apos;t tell whether a purchase inside
              those limits was the one you wanted. That makes it a fit for agents that pay <strong>vendors you already know, again and
              again</strong>: API and data subscriptions, compute, a team&apos;s recurring tools. You confirm the vendor once; after that the
              agent pays on its own, within budget.
            </p>
            <ul>
              <li>
                <strong>The payee list comes from you, never from a page the agent reads.</strong> In the demo it&apos;s written into the
                mandate at setup. That&apos;s why a hacked shop page can change what the agent <em>tries</em> to pay, but not where money can go.
              </li>
              <li>
                <strong>Each bill is paid once.</strong> The agent passes the invoice or order id as <code>ref</code>. The vault tracks it per
                owner and payee across all of the owner&apos;s mandates, so a second payment of the same bill is refused as <code>DuplicateRef</code>,
                even from a new mandate after a revoke. The shop also keeps its own list of settled invoices. This guards against an agent that is
                confused, such as a retry, not against a stolen agent key: the agent picks the ref, so that key can send a new one, within the caps.
              </li>
              <li>
                <strong>Big or unusual payments wait for you</strong> above the approval threshold, and small caps bound what a wrong order can
                cost.
              </li>
              <li>
                <strong>Not the goal:</strong> an agent that shops on any website. That needs merchant verification and order checks this
                project doesn&apos;t claim to solve.
              </li>
            </ul>
            <p>
              Spending caps already exist elsewhere: Safe has a daily-allowance module with an AI-agent example, and Base and MetaMask have
              spend permissions. What TwinSeal adds is the hybrid rule: on Aevum, granting power, withdrawing and changing keys all need an
              ECDSA <em>and</em> an ML-DSA-65 signature, verified by a contract at the application layer (Aevum&apos;s native post-quantum
              accounts and precompiles come in a later phase), and every refused payment stays on chain with its reason.
            </p>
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
              Refused payments don&apos;t revert on purpose. A reverted transaction keeps no event saying what was refused and why, while a
              refusal here is an event with its reason, evidence of every blocked attempt. The <a href="/audit">Audit log</a> reads them back.
            </p>
            <div className="callout">
              <p>
                <strong>If you integrate:</strong> a refused <code>agentPay</code> is still a successful transaction. Only a <code>Paid</code>{" "}
                event means money moved. Check for it (payee, amount and ref). A contract calling <code>agentPay</code> can also check the <code>status</code> it returns (0 paid, 1
                held, 2 refused). Never treat <code>receipt.status</code> alone as a payment.
              </p>
            </div>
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
                  <tr><td>Revoke one mandate, or all (<code>revokeAll</code>)</td><td>owner</td><td>the wallet only. <code>revokeAll</code> also cancels any mandate you signed but haven&apos;t submitted, and held payments can no longer be approved; anyone can close them with <code>expire</code></td></tr>
                  <tr><td>Approve or reject a held payment</td><td>owner</td><td>the wallet only. Approval can&apos;t widen anything: it releases that one request (same payee, amount and invoice), once, and only if every rule of the mandate still holds at that moment</td></tr>
                  <tr><td>Pay inside the mandate</td><td>agent</td><td>the agent&apos;s key</td></tr>
                  <tr><td>Withdraw its own held payment (<code>cancel</code>)</td><td>agent</td><td>the agent&apos;s key. It only removes power: nothing moves, and the request&apos;s invoice ref and place in the queue are freed</td></tr>
                  <tr><td>Fund the vault, send tokens or NFTs</td><td>anyone</td><td>grants no power</td></tr>
                </tbody>
              </table>
            </div>
            <p>
              Both signatures cover the same EIP-712 digest: the action type, every field of the mandate, the owner&apos;s nonce, the chain
              and the vault&apos;s address. A signature works once, on one chain, for one vault. There is no upgrade function and no
              wallet-only recovery: nothing lets one key change the rules.
            </p>
          </section>

          <section id="reasons">
            <h2>Refusal reasons</h2>
            <p>
              Each <code>Refused</code> event carries one of these. <code>previewRef(mandateId, payee, amount, ref)</code> returns the same reason
              without sending anything, except <code>TooManyHeld</code>, which is only known when paying.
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
                <strong>Why a vault needs it:</strong> a quantum computer could derive an ECDSA key from its public key, which a wallet reveals
                with its first transaction. The keys worth that are long-lived ones guarding a lot, like the owner&apos;s wallet key, which
                creates mandates and withdraws the whole balance. NIST plans to deprecate ECDSA after 2030 and disallow it after 2035 (
                <a href="https://labs.cloudsecurityalliance.org/research/csa-research-note-nist-ir8547-pqc-transition-20261030-csa-st/" target="_blank" rel="noreferrer">
                  IR 8547
                </a>
                ), and a vault deployed now holds funds into that window. So adding power needs an ML-DSA-65 signature too; payments, bounded by
                the caps, don&apos;t.
              </li>
              <li>
                <strong>Why it matters here:</strong> on the day ECDSA is broken, an attacker with the owner&apos;s wallet key still couldn&apos;t
                withdraw from the vault or give the agent more power. (The agent&apos;s key and approvals stay ECDSA, so payments to listed
                payees inside the caps would still be possible.)
              </li>
              <li>
                <strong>Where the key lives:</strong> the owner&apos;s ML-DSA-65 key is derived from a 32-byte seed generated in the browser on
                the <a href="/mandate">Your mandate</a> page, and it signs there. The owner then downloads it as a file encrypted with a
                passphrase (PBKDF2-SHA256, AES-256-GCM) and opens it once with that passphrase; the page unlocks funding only after that check.
                Restoring the file in another browser is checked against the key on chain.
              </li>
              <li>
                <strong>If the key is lost:</strong> the owner can still revoke every mandate with the wallet alone, so the agent can be
                stopped. Withdrawing and sealing new mandates need the key, by design: a wallet-only recovery path would let a stolen or
                quantum-broken wallet take the vault, which is exactly what the second seal prevents.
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
                  <tr><td><code>GET /api/agent</code></td><td>Whether the scripted agent is enabled, its address, and the demo&apos;s health: gas left in the agent and shop wallets, the gift budget, and when the demo mandate expires</td></tr>
                  <tr><td><code>POST /api/agent</code></td><td><code>{"{chainId, attack}"}</code>: runs one attack as the agent and returns each step&apos;s outcome and transaction</td></tr>
                  <tr><td><code>GET /api/agent/llm</code></td><td>Whether the real-LLM mode is enabled</td></tr>
                  <tr><td><code>POST /api/agent/llm</code></td><td><code>{"{chainId, scenario, injection}"}</code>: runs Claude as a purchasing agent, on a hacked shop page or with your text on it, and returns the transcript</td></tr>
                  <tr><td><code>GET /api/datashop</code></td><td><code>402 Payment Required</code>, with the price and where to pay</td></tr>
                  <tr><td><code>GET /api/datashop?tx=0x…</code></td><td>Checks the vault&apos;s <code>Paid</code> event in that transaction (add <code>&amp;invoice=</code> to match an invoice) and serves the data, once per payment and invoice. The demo keeps that record in memory, per server instance</td></tr>
                </tbody>
              </table>
            </div>
            <p>
              A mined transaction is not a payment. A refused request succeeds on chain too (that&apos;s how the refusal is recorded), so the
              API and the shop read the vault&apos;s events: <code>Paid</code>, <code>ApprovalRequested</code> (held) or <code>Refused</code>.
              Every result on this site says which one happened.
            </p>
            <p>
              The agent routes simulate every call before sending it, and are rate limited per IP and per day so the demo&apos;s gas wallet
              can&apos;t be drained.
            </p>
          </section>

          <section id="run">
            <h2>Run it yourself</h2>
            <p>You need Node 22+, pnpm and Foundry.</p>
            <Code>{`
make install && make build && make test

# terminal 1: local chain with Aevum's EVM rules
make anvil

# terminal 2
make deploy-local   # verifier, MockUSD8, TwinSealVault, demo mandates, web config
make dev
`}</Code>
            <p>
              On Aevum testnet, copy <code>.env.example</code> to <code>.env</code> with two test wallets (<code>DEPLOYER_PRIVATE_KEY</code>,{" "}
              <code>AGENT_PRIVATE_KEY</code>), then run <code>make deploy-aevum</code>. The live Claude mode needs{" "}
              <code>ANTHROPIC_API_KEY</code> in <code>web/.env.local</code>; set a spend limit on that key in the Anthropic Console as well.
            </p>
          </section>

          <section id="limits">
            <h2>Limitations</h2>
            <ul>
              <li>The ML-DSA-65 verifier is experimental and not audited, upstream or in this port.</li>
              <li>The owner keeps the post-quantum key&apos;s backup file and its passphrase. Losing the browser copy and either of them blocks withdrawals and new mandates (revoking still works). The checked-backup rule lives in the page; the contract only refuses deposits for an owner with no post-quantum key. While in use, the key sits unencrypted in browser storage. A real product would add hardware or split-key storage.</li>
              <li>Losing the wallet (not having it stolen) locks the vault too. Withdrawals and revokes are sent by the owner&apos;s own wallet, so without it the money stays put even with the post-quantum key, and the agent stops only when its mandate expires. Any recovery that works with one key alone would undo the point of needing both.</li>
              <li>The vault refuses a second payment with the same ref to the same payee. The agent supplies the ref, so this stops a confused agent, not a stolen agent key: that key can pay a listed payee again under a new or empty ref, within the caps. A shop that reuses invoice numbers, or a payment made outside this vault, needs the shop&apos;s own records.</li>
              <li>The vault checks the payee, the amounts and the invoice id, not whether an order is the right one. Keep caps small and the threshold low for anything new.</li>
              <li>The daily cap resets on UTC days, by block time, so a burst around midnight can spend up to two days&apos; caps.</li>
              <li>The home page counts refused requests, retries included. It is a record of attempts, not of separate attackers.</li>
              <li>A ref is used up by any payment that carried it, whatever the amount. If an agent pays the wrong amount against an invoice, the shop issues a new one.</li>
              <li>The public demo&apos;s rate limits and DataShop records live in memory, and the LLM budget in a temp file, per server instance. The Anthropic key&apos;s own spend limit is the hard cap.</li>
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
