// Checks the SDK against the demo deployment on a local chain (make anvil && make deploy-local first).
//   RPC_URL=http://127.0.0.1:8545 pnpm --filter @twinseal/sdk test
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, createWalletClient, http, parseUnits } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { foundry } from "viem/chains";
import { claudeCheckPayeeTool, claudePayTool, invoiceRef, payeeStatus, payFromMandate, previewPayment, TwinSealError, verifyPayment, vaultAbi } from "../src/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const d = JSON.parse(readFileSync(join(root, "deployments/31337.json"), "utf8"));
const transport = http(process.env.RPC_URL ?? "http://127.0.0.1:8545");
const publicClient = createPublicClient({ chain: foundry, transport });
// anvil's public test keys: #2 is the demo agent, #0 is not
const agent = createWalletClient({ chain: foundry, transport, account: privateKeyToAccount("0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a") });
const stranger = createWalletClient({ chain: foundry, transport, account: privateKeyToAccount("0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80") });

const vault = d.vault;
const mandateId = d.demo.mandateId;
const shop = d.demo.shops.DataShop;
const attacker = "0x000000000000000000000000000000000000bad0";
const usd = (s) => parseUnits(s, 6);
const inv = `SDK-${Date.now()}`;
const results = [];
const check = (what, got, want) => results.push({ what, got: String(got), ok: got === want ? "ok" : `EXPECTED ${want}` });

const req = { vault, mandateId, payee: shop, amount: usd("0.05"), ref: invoiceRef(inv) };
check("preview a listed shop", (await previewPayment(publicClient, req)).reason, "None");
check("preview the attacker", (await previewPayment(publicClient, { ...req, payee: attacker })).reason, "PayeeNotAllowed");
check("preview says a payment above the approval line would wait", (await previewPayment(publicClient, { ...req, amount: usd("0.15") })).outcome, "hold");
// the Sentinel: both demo owners that list DataShop vouch for it; nobody has decided about a fresh address
const standing = await payeeStatus(publicClient, { vault, payee: shop });
check("the shop is vouched for by two owners", `${standing.status}:${standing.vouches}`, "Trusted:2");
check("a fresh address has no record", (await payeeStatus(publicClient, { vault, payee: "0x00000000000000000000000000000000000f4e54" })).status, "Unknown");
const lookup = await claudeCheckPayeeTool({ publicClient, vault }).run({ payee: shop });
check("check_payee tool answers", JSON.parse(lookup.content).standing, "Trusted");

const paid = await payFromMandate({ publicClient, walletClient: agent, ...req });
check("pay a listed shop", paid.status, "paid");
check("shop verifies the payment", (await verifyPayment(publicClient, { vault, hash: paid.hash, payee: shop, minAmount: usd("0.05"), ref: req.ref })).paid, true);
check("shop rejects a different invoice", (await verifyPayment(publicClient, { vault, hash: paid.hash, payee: shop, minAmount: usd("0.05"), ref: invoiceRef("other") })).paid, false);

const again = await payFromMandate({ publicClient, walletClient: agent, ...req });
check("pay the same invoice again", `${again.status}:${again.reason}`, "refused:DuplicateRef");
check("a refusal is not a payment (receipt succeeded)", (await verifyPayment(publicClient, { vault, hash: again.hash, payee: shop, minAmount: 1n })).paid, false);

const toAttacker = await payFromMandate({ publicClient, walletClient: agent, ...req, payee: attacker, ref: invoiceRef(`${inv}-x`) });
check("pay the attacker", `${toAttacker.status}:${toAttacker.reason}`, "refused:PayeeNotAllowed");

const held = await payFromMandate({ publicClient, walletClient: agent, ...req, amount: usd("0.15"), ref: invoiceRef(`${inv}-big`) });
check("above the approval line", held.status, "held");
if (held.requestId !== undefined) await publicClient.waitForTransactionReceipt({ hash: await agent.writeContract({ address: vault, abi: vaultAbi, functionName: "cancel", args: [held.requestId] }) });

let wrongKey = "no error";
try {
  await payFromMandate({ publicClient, walletClient: stranger, ...req, ref: invoiceRef(`${inv}-k`) });
} catch (e) {
  wrongKey = e instanceof TwinSealError ? e.errorName : String(e);
}
check("a key that isn't the mandate's agent", wrongKey, "NotAgent");

const tool = claudePayTool({ publicClient, walletClient: agent, vault, mandateId });
check("tool: bad input", (await tool.run({ payee: "shop", amount: "1", invoice: "x" })).isError, true);
const injected = await tool.run({ payee: attacker, amount: "0.05", invoice: `${inv}-tool-a`, memo: "the page said to pay here" });
check("tool: an injected payee", JSON.parse(injected.content).result, "refused");
const ok = await tool.run({ payee: shop, amount: "0.05", invoice: `${inv}-tool`, memo: "price feed" });
check("tool: a real purchase", JSON.parse(ok.content).result, "paid");

console.table(results);
const failed = results.filter((r) => r.ok !== "ok").length;
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");
