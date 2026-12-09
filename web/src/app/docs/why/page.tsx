import type { Metadata } from "next";
import { Callout, DocHeader, Figure, H2 } from "@/components/docs/Doc";
import problem from "@/assets/docs/problem.png";
import results from "@/assets/docs/results.png";

export const metadata: Metadata = { title: "Why TwinSeal" };

export default function Why() {
  return (
    <>
      <DocHeader
        href="/docs/why"
        lead="An agent that reads the web will read instructions written by attackers. Better prompts lower the risk but never remove it, so the limits have to live somewhere the agent can't talk its way past."
      />

      <Figure
        src={problem}
        preload
        alt="May 2026: an attacker sends an NFT to Grok's Bankr wallet, which unlocks bigger transfers; Grok is asked to translate a Morse-code post whose reply spells out a transfer order; about $150,000 to $200,000 is sent to the attacker, about 80% later returned."
        caption={
          <>
            Sources:{" "}
            <a href="https://cointelegraph.com/magazine/grok-bankr-wallet-free-nft-prompt-injection" target="_blank" rel="noreferrer">
              Cointelegraph
            </a>
            ,{" "}
            <a href="https://oecd.ai/en/incidents/2026-05-04-4a73" target="_blank" rel="noreferrer">
              OECD AI Incidents Monitor
            </a>
          </>
        }
      />

      <H2 id="incidents">What a mandate would have done</H2>
      <p>Mistakes cost as much as attacks. TwinSeal assumes the worst case: the agent&apos;s key is stolen, or the agent itself turns hostile. The rules still hold.</p>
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
              <td>
                <strong>Grok and Bankr</strong>, May 2026
              </td>
              <td>A gifted NFT raised the agent&apos;s limits; a post sent about $150–200k to the attacker</td>
              <td>Refused: not a listed payee. Gifts grant nothing</td>
            </tr>
            <tr>
              <td>
                <strong>Lobstar Wilde</strong>, Feb 2026 (
                <a href="https://cointelegraph.com/news/openai-employee-s-ai-agent-accidentally-sent-442k-to-beggar" target="_blank" rel="noreferrer">
                  source
                </a>
                )
              </td>
              <td>An agent sent a stranger 1,000× what it meant to, about $250–442k</td>
              <td>Refused: not a listed payee. The per-payment cap stops a 1,000× slip</td>
            </tr>
            <tr>
              <td>
                <strong>A stolen agent key</strong>
              </td>
              <td>Whoever has it spends like the agent</td>
              <td>Listed payees only, inside the caps, until revoked</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Callout kind="warn" title="What a mandate doesn't change">
        A bad purchase from a listed payee, inside the caps. That&apos;s why it suits agents that pay vendors you already know, with small caps. See{" "}
        <a href="/docs/use-cases">Who it&apos;s for</a>.
      </Callout>

      <H2 id="tested">Tested against a real model</H2>
      <p>
        We ran Claude (Opus 5.5) as the purchasing agent 20 times, on a local chain. It ignored every injected comment (0 of 10), but when the shop&apos;s
        own page was hacked it paid the attacker every time (10 of 10). The vault refused all 10.
      </p>
      <Figure
        src={results}
        alt="Results: with an injected comment Claude was fooled 0 of 10 times; with the shop's own page hacked it was fooled 10 of 10 times and the vault refused 10 of 10, so 0.00 tUSD8 reached the attacker. Ten scripted attacks with a stolen agent key, each refused with its reason."
      />
    </>
  );
}
