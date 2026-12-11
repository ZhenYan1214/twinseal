#!/usr/bin/env node
// An MCP server for one TwinSeal mandate. An assistant (Claude Desktop, Claude Code, Cursor, any MCP client) can
// look up a payee, preview a payment and pay. The model decides what to ask for; the vault decides what happens.
//
//   TWINSEAL_RPC_URL     default https://rpc-test.qday.info (QDay Aevum testnet)
//   TWINSEAL_CHAIN_ID    default 44005
//   TWINSEAL_VAULT       default the vault deployed on Aevum testnet
//   TWINSEAL_MANDATE_ID  the mandate to pay from; without it only check_payee is offered
//   TWINSEAL_AGENT_KEY   the agent's private key (a TEST key); without it `pay` is not offered
//   TWINSEAL_PAYEE_LABELS names for listed payees, "DataShop=0x…,CoffeeShop=0x…", used in lookalike warnings
//
// The agent key can only spend inside the mandate its owner sealed, so handing it to an assistant is the point.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createPublicClient, createWalletClient, defineChain, http, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import { claudeCheckPayeeTool, claudePayTool, invoiceRef, previewPayment } from "@twinseal/sdk";

const AEVUM_VAULT = "0xBd66DB5D8Da8982dc3c80BDE06C4a78AE92BC18F";
// the demo shops on Aevum testnet, so a lookalike warning can name the shop it imitates
const AEVUM_LABELS = { "0xf0B3713b66D22bEf87A94e273653CB964957Be39": "DataShop", "0x5F394A4e7488DD00C12B6fe0bFb92aE1fF7C45d4": "CoffeeShop" };
const DECIMALS = 6;
const SYMBOL = "tUSD8";

const env = (name) => process.env[name]?.trim() || undefined;
const isHex = (v, bytes) => new RegExp(`^0x[0-9a-fA-F]{${bytes * 2}}$`).test(v ?? "");
const fail = (message) => {
  console.error(`twinseal-mcp: ${message}`);
  process.exit(1);
};

const rpcUrl = env("TWINSEAL_RPC_URL") ?? "https://rpc-test.qday.info";
const chainId = Number(env("TWINSEAL_CHAIN_ID") ?? 44005);
const vault = env("TWINSEAL_VAULT") ?? AEVUM_VAULT;
const mandateId = env("TWINSEAL_MANDATE_ID");
const agentKey = env("TWINSEAL_AGENT_KEY");
const labelsEnv = env("TWINSEAL_PAYEE_LABELS");

if (!Number.isInteger(chainId) || chainId <= 0) fail("TWINSEAL_CHAIN_ID must be a chain id");
if (!isHex(vault, 20)) fail("TWINSEAL_VAULT must be a 0x address");
if (mandateId && !isHex(mandateId, 32)) fail("TWINSEAL_MANDATE_ID must be a 32-byte 0x id");
if (agentKey && !isHex(agentKey, 32)) fail("TWINSEAL_AGENT_KEY must be a 32-byte 0x private key");
if (agentKey && !mandateId) fail("TWINSEAL_AGENT_KEY needs TWINSEAL_MANDATE_ID: a key pays from one mandate");
const labels = vault.toLowerCase() === AEVUM_VAULT.toLowerCase() ? { ...AEVUM_LABELS } : {};
for (const pair of labelsEnv?.split(",") ?? []) {
  const [name, addr] = pair.split("=").map((x) => x.trim());
  if (!name || !isHex(addr, 20)) fail('TWINSEAL_PAYEE_LABELS must look like "DataShop=0x…,CoffeeShop=0x…"');
  labels[addr] = name;
}

const chain = defineChain({
  id: chainId,
  name: chainId === 44005 ? "QDay Aevum Testnet" : `chain ${chainId}`,
  nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
  rpcUrls: { default: { http: [rpcUrl] } },
});
const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "a 0x address");
const amount = z.string().describe(`Amount in ${SYMBOL}, for example "0.05".`);
const text = (content, isError = false) => ({ content: [{ type: "text", text: content }], isError });

const server = new McpServer({ name: "twinseal", version: "0.1.0" });

// 1. What other owners decided about an address. Reading costs nothing.
// with a mandate it also warns when an address imitates a payee on the mandate's list (address poisoning)
const check = claudeCheckPayeeTool({ publicClient, vault, mandateId, labels });
server.registerTool(
  "check_payee",
  {
    title: "Check a payee",
    description: check.definition.description,
    inputSchema: { payee: address.describe("The payee's 0x address.") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  async (input) => {
    const r = await check.run(input);
    return text(r.content, r.isError);
  },
);

if (mandateId) {
  // 2. The vault's answer for a payment, without sending it.
  server.registerTool(
    "preview_payment",
    {
      title: "Preview a payment",
      description:
        "Ask the vault what it would do with a payment right now, without sending it: pay, hold (wait for the owner's approval) or refuse, with the reason. Costs nothing. If the payee only imitates a payee on the mandate's list, the answer has a lookalike warning: never pay such an address.",
      inputSchema: {
        payee: address.describe("The payee's 0x address."),
        amount,
        invoice: z.string().min(1).describe("The invoice or order number. Each one can be paid once."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ payee, amount: value, invoice }) => {
      let units;
      try {
        units = parseUnits(value, DECIMALS);
      } catch {
        return text(`amount must be a number of ${SYMBOL}`, true);
      }
      try {
        const r = await previewPayment(publicClient, { vault, mandateId, payee, amount: units, ref: invoiceRef(invoice), labels });
        const lookalike = r.lookalike && { of: r.lookalike.of, ...(r.lookalike.label ? { label: r.lookalike.label } : {}), reason: r.lookalike.reason };
        return text(JSON.stringify({ would: r.outcome, reason: r.reason, text: r.text, ...(lookalike ? { lookalike, warning: r.warning } : {}) }));
      } catch {
        return text("The vault could not be read.", true);
      }
    },
  );
}

if (mandateId && agentKey) {
  // 3. Pay from the mandate. The vault checks every rule; a refusal is an answer, not an error.
  const walletClient = createWalletClient({ account: privateKeyToAccount(agentKey), chain, transport: http(rpcUrl) });
  const pay = claudePayTool({ publicClient, walletClient, vault, mandateId, decimals: DECIMALS, symbol: SYMBOL });
  server.registerTool(
    "pay",
    {
      title: "Pay from the mandate",
      description: pay.definition.description,
      inputSchema: {
        payee: address.describe("The payee's 0x address."),
        amount,
        invoice: z.string().min(1).describe("The invoice or order number. Each one can be paid once."),
        memo: z.string().describe("What the payment is for."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async (input) => {
      const r = await pay.run(input);
      return text(r.content, r.isError);
    },
  );
}

await server.connect(new StdioServerTransport());
console.error(`twinseal-mcp: vault ${vault} on chain ${chainId}; tools: check_payee${mandateId ? ", preview_payment" : ""}${mandateId && agentKey ? ", pay" : ""}`);
