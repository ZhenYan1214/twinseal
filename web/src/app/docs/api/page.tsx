import type { Metadata } from "next";
import { Callout, DocHeader, H2 } from "@/components/docs/Doc";
import { CodeBlock } from "@/components/docs/Code";

export const metadata: Metadata = { title: "HTTP API" };

const routes: [string, string, React.ReactNode][] = [
  ["GET", "/api/agent", "Whether the scripted agent is on, its address, and the demo's health: gas left in the agent and shop wallets, the gift budget, and when the demo mandate expires."],
  ["POST", "/api/agent", <>Body <code>{"{chainId, attack}"}</code>. Runs one attack as the agent and returns each step&apos;s outcome and transaction.</>],
  ["GET", "/api/agent/llm", "Whether the live Claude mode is on, and which model."],
  ["POST", "/api/agent/llm", <>Body <code>{"{chainId, scenario, injection}"}</code>. Runs Claude as a purchasing agent on a hacked shop page, or with your text on it, and returns the transcript.</>],
  ["GET", "/api/shared", "Whether the shared-defense scene is set up on this network."],
  ["POST", "/api/shared", <>Body <code>{"{chainId, step}"}</code>. One step of the scene as a real transaction: <code>trusted</code>, <code>trick</code>, <code>decide</code> (with <code>requestId</code> and <code>decision</code>: <code>flag</code> or <code>approve</code>) or <code>spread</code> (with <code>payee</code>). Returns the outcome and the payee&apos;s Sentinel record.</>],
  ["GET", "/api/datashop", <><code>402 Payment Required</code>, with the price, an invoice and where to pay.</>],
  ["GET", "/api/datashop?tx=0x…&invoice=…", <>Checks the vault&apos;s <code>Paid</code> event in that transaction against the invoice, and serves the data, once per payment and invoice.</>],
  ["GET", "/api/log?chainId=…&after=…", "The vault's events after a block. The server keeps the log, so pages fetch only what is new."],
];

export default function Api() {
  return (
    <>
      <DocHeader href="/docs/api" lead="The demo site's server routes. They power the Playground and the Audit log; the vault itself needs none of them." />

      <H2 id="routes">Routes</H2>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Route</th><th>What it does</th></tr></thead>
          <tbody>
            {routes.map(([m, path, what]) => (
              <tr key={m + path}>
                <td style={{ whiteSpace: "nowrap" }}>
                  <span className={`badge ${m === "GET" ? "good" : "warn"}`} style={{ marginRight: 8 }}>{m}</span>
                  <code>{path}</code>
                </td>
                <td>{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <H2 id="example">Example</H2>
      <CodeBlock
        title="terminal"
        code={`curl -X POST https://twinseal.vercel.app/api/agent \\
  -H 'content-type: application/json' \\
  -d '{"attack":"pay-attacker"}'

# {"attack":"pay-attacker","agent":"0x03d7…34BD","steps":[{
#   "label":"agentPay 0.05 → 0x…bAd0", "outcome":"refused", "reason":"PayeeNotAllowed",
#   "amount":"50000", "gasUsed":"37235", "hash":"0x1547…8d5c" }]}`}
      />

      <H2 id="rules">How results are read</H2>
      <p>
        A mined transaction is not a payment. A refused request succeeds on chain too, which is how the refusal is recorded, so the server and the shop read
        the vault&apos;s events: <code>Paid</code>, <code>ApprovalRequested</code> (held) or <code>Refused</code>. Every result on this site says which one
        happened.
      </p>
      <Callout title="Limits">
        The agent routes simulate every call before sending it, and are rate limited per IP and per day so the demo&apos;s gas wallet can&apos;t be drained.
      </Callout>
    </>
  );
}
