import type { Metadata } from "next";
import { repoUrl } from "@/lib/env";
import { Callout, DocHeader, H2 } from "@/components/docs/Doc";
import { CodeBlock, Tabs } from "@/components/docs/Code";

export const metadata: Metadata = { title: "SDK" };

const agent = `
import { payFromMandate, invoiceRef } from "@twinseal/sdk";

const r = await payFromMandate({
  publicClient, walletClient, vault, mandateId,
  payee, amount: 50_000n,            // 0.05 tUSD8 (6 decimals)
  ref: invoiceRef("INV-1042"),
});
// r.status: "paid" | "held" | "refused"
// r.reason: "PayeeNotAllowed" | "OverDailyCap" | …   r.text: in plain words
`;

const claude = `
import Anthropic from "@anthropic-ai/sdk";
import { claudePayTool } from "@twinseal/sdk";

const pay = claudePayTool({ publicClient, walletClient, vault, mandateId });

const response = await new Anthropic().messages.create({
  model: "claude-opus-5-5",
  max_tokens: 2000,
  tools: [pay.definition],
  messages,
});
// for each tool_use block named "pay":
//   const { content, isError } = await pay.run(block.input)
`;

const shop = `
import { verifyPayment, invoiceRef } from "@twinseal/sdk";

const v = await verifyPayment(publicClient, {
  vault, hash,
  payee: myAddress,
  minAmount: 50_000n,
  ref: invoiceRef("INV-1042"),
});
if (!v.paid) return reply402(v.why); // "refused: this payee is not on the mandate's list", …
`;

export default function Sdk() {
  return (
    <>
      <DocHeader href="/docs/sdk" lead="Pay from a mandate, check a payment, or give a Claude agent a pay tool, the way the vault means it." />

      <Callout kind="warn" title="The one thing to get right">
        A refused payment doesn&apos;t revert. The vault emits <code>Refused(reason)</code> in a transaction that succeeds, so the receipt says
        &ldquo;success&rdquo; either way. The SDK reads the vault&apos;s events for this transaction and this invoice, and tells you <code>paid</code>,{" "}
        <code>held</code> or <code>refused</code>.
      </Callout>

      <H2 id="install">Get it</H2>
      <p>
        It lives in this repository as{" "}
        <a href={`${repoUrl}/tree/main/packages/sdk`} target="_blank" rel="noreferrer">
          <code>packages/sdk</code>
        </a>{" "}
        (not on npm yet) and works with <a href="https://viem.sh" target="_blank" rel="noreferrer">viem</a> clients.
      </p>
      <CodeBlock title="terminal" code={`git clone ${repoUrl}\ncd twinseal && pnpm install`} />

      <H2 id="use">Use it</H2>
      <Tabs
        tabs={[
          { label: "An agent pays", content: <CodeBlock title="agent.js" code={agent} /> },
          { label: "Claude pays", content: <CodeBlock title="claude-agent.js" code={claude} /> },
          { label: "A shop checks", content: <CodeBlock title="shop.js" code={shop} /> },
        ]}
      />
      <ul className="doc-list">
        <li>
          <code>payFromMandate</code> simulates first, sends a legacy transaction (Aevum accepts no other kind), and checks the receipt is for its own
          transaction. It throws <code>TwinSealError</code> only when the call itself is rejected, such as <code>NotAgent</code>.
        </li>
        <li>
          <code>previewPayment(publicClient, req)</code> gives the vault&apos;s answer without a transaction (except <code>TooManyHeld</code>, only known
          when paying).
        </li>
        <li>
          With <code>claudePayTool</code>, the model decides what to pay and the vault decides whether it&apos;s allowed. A prompt injection can change what
          the model asks for, but not the mandate&apos;s payees or caps.{" "}
          <a href={`${repoUrl}/blob/main/packages/sdk/examples/claude-pay-agent.mjs`} target="_blank" rel="noreferrer">
            examples/claude-pay-agent.mjs
          </a>{" "}
          is a full run against a shop page that carries an injection.
        </li>
      </ul>

      <H2 id="tests">Tests</H2>
      <CodeBlock title="terminal" code={`make anvil && make deploy-local     # a local chain with the demo mandate\npnpm --filter @twinseal/sdk test     # 13 checks`} />
      <p>
        A payment, a shop&apos;s check, a duplicate invoice, an attacker payee, a held payment, a wrong agent key, and the Claude tool with bad and injected
        input.
      </p>
    </>
  );
}
