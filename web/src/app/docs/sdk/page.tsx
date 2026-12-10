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

const lookup = `
import { payeeStatus, claudeCheckPayeeTool } from "@twinseal/sdk";

const r = await payeeStatus(publicClient, { vault, payee });
// r.status: "Unknown" | "Trusted" | "Disputed" | "Flagged"
// r.vouches, r.flags: owners who vouch for it, owners who flagged it

// the same lookup as a tool for a Claude agent
const check = claudeCheckPayeeTool({ publicClient, vault });
// tools: [pay.definition, check.definition]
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

const mcpConfig = `
{
  "mcpServers": {
    "twinseal": {
      "command": "node",
      "args": ["/path/to/twinseal/packages/mcp/src/server.js"],
      "env": {
        "TWINSEAL_MANDATE_ID": "0x…",
        "TWINSEAL_AGENT_KEY": "0x… (the agent's test key)"
      }
    }
  }
}
`.trim();

export default function Sdk() {
  return (
    <>
      <DocHeader href="/docs/sdk" lead="Pay from a mandate, check a payment, look up what other owners decided about a payee, or give a Claude agent its tools, the way the vault means it." />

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
          { label: "Look up a payee", content: <CodeBlock title="lookup.js" code={lookup} /> },
        ]}
      />
      <ul className="doc-list">
        <li>
          <code>payFromMandate</code> simulates first, sends a legacy transaction (Aevum accepts no other kind), and checks the receipt is for its own
          transaction. It throws <code>TwinSealError</code> only when the call itself is rejected, such as <code>NotAgent</code>.
        </li>
        <li>
          <code>previewPayment(publicClient, req)</code> gives the vault&apos;s answer without a transaction: <code>pay</code>, <code>hold</code> or{" "}
          <code>refuse</code>, with the reason.
        </li>
        <li>
          <code>payeeStatus</code> reads the <a href="/docs/shared-defense">Sentinel</a>. For a model it is advice; the vault enforces the same record at
          payment time, whatever the model does with it.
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

      <H2 id="mcp">MCP server</H2>
      <p>
        <a href={`${repoUrl}/tree/main/packages/mcp`} target="_blank" rel="noreferrer">
          @twinseal/mcp
        </a>{" "}
        serves the same calls to Claude Desktop, Claude Code, Cursor or any other MCP client, as three tools: <code>check_payee</code>,{" "}
        <code>preview_payment</code> and <code>pay</code>. With no configuration it reads the vault on Aevum testnet, so <code>check_payee</code>{" "}
        works at once. A mandate id adds <code>preview_payment</code>; the agent&apos;s key adds <code>pay</code>.
      </p>
      <CodeBlock title="claude_desktop_config.json" code={mcpConfig} />
      <p>
        The agent&apos;s key can only spend inside the mandate its owner sealed, which is why it is safe to hand to an assistant.{" "}
        <a href="https://explorer-test.qday.info/tx/0x4f41252f7f982e00a742a36bf165e5b94c0eb1be913ae88715de9ff6b7a935e9" target="_blank" rel="noreferrer">
          A payment sent through the <code>pay</code> tool
        </a>{" "}
        to an address on nobody&apos;s list was refused by the vault. <code>pnpm --filter @twinseal/mcp test</code> runs 9 checks against Aevum testnet
        and sends nothing.
      </p>

      <H2 id="tests">Tests</H2>
      <CodeBlock title="terminal" code={`make anvil && make deploy-local     # a local chain with the demo mandate\npnpm --filter @twinseal/sdk test     # 17 checks`} />
      <p>
        A payment, a shop&apos;s check, a duplicate invoice, an attacker payee, a held payment, a wrong agent key, payee lookups, and the Claude tools
        with bad and injected input.
      </p>
    </>
  );
}
