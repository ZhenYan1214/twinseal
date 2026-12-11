// Starts the MCP server the way a client would (stdio) and calls its read-only tools against the vault on Aevum
// testnet. Nothing is sent and no key is needed. `pnpm --filter @twinseal/mcp test`
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const d = JSON.parse(readFileSync(join(here, "../../../deployments/44005.json"), "utf8"));
const dataShop = d.demo.shops.DataShop ?? Object.values(d.demo.shops)[0];
const STRANGER = "0x000000000000000000000000000000000000dEaD";
// starts and ends like DataShop: what an address-poisoning attacker sends dust from
const LOOKALIKE = `${dataShop.slice(0, 6)}${"0".repeat(32)}${dataShop.slice(-4)}`.toLowerCase(); // no checksum to get wrong

let failed = 0;
const ok = (name, pass, detail = "") => {
  console.log(`${pass ? "ok  " : "FAIL"} ${name}${detail ? `  ${detail}` : ""}`);
  if (!pass) failed++;
};

async function connect(extraEnv) {
  const env = { ...process.env, ...extraEnv };
  delete env.TWINSEAL_AGENT_KEY; // this test never pays
  const client = new Client({ name: "twinseal-mcp-test", version: "0.1.0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "../src/server.js")], env, stderr: "ignore" }));
  return client;
}
const call = async (client, name, args) => {
  const r = await client.callTool({ name, arguments: args });
  const body = r.content?.[0]?.text ?? "";
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    json = null;
  }
  return { isError: !!r.isError, body, json };
};

// without a mandate: the lookup only
let client = await connect({ TWINSEAL_MANDATE_ID: "" });
let tools = (await client.listTools()).tools.map((t) => t.name).sort();
ok("no mandate: only check_payee is offered", tools.join() === "check_payee", tools.join());
await client.close();

// with the demo mandate and no key: lookup and preview, never pay
client = await connect({ TWINSEAL_MANDATE_ID: d.demo.mandateId });
tools = (await client.listTools()).tools.map((t) => t.name).sort();
ok("mandate, no key: check_payee and preview_payment, no pay", tools.join() === "check_payee,preview_payment", tools.join());

let r = await call(client, "check_payee", { payee: dataShop });
ok("check_payee: DataShop is Trusted", r.json?.standing === "Trusted" && r.json.owners_vouching >= 2 && r.json.owners_flagging === 0, r.body);

r = await call(client, "check_payee", { payee: STRANGER });
ok("check_payee: an address nobody decided about is Unknown", r.json?.standing === "Unknown", r.body);

r = await call(client, "check_payee", { payee: LOOKALIKE });
ok(
  "check_payee: a lookalike of DataShop is off the mandate and warned about",
  r.json?.on_mandate === false && r.json.lookalike?.of === dataShop && r.json.lookalike.label === "DataShop" && /address-poisoning/.test(r.json.warning),
  r.body,
);

r = await call(client, "check_payee", { payee: "not-an-address" });
ok("check_payee: a bad address is an error, not a crash", r.isError, r.body.slice(0, 80));

r = await call(client, "preview_payment", { payee: dataShop, amount: "0.05", invoice: `mcp-test-${Date.now()}` });
ok("preview_payment: a listed shop inside the caps would be paid", r.json?.would === "pay", r.body);

r = await call(client, "preview_payment", { payee: STRANGER, amount: "0.05", invoice: `mcp-test-${Date.now()}` });
ok("preview_payment: a stranger would be refused", r.json?.would === "refuse" && r.json.reason === "PayeeNotAllowed", r.body);

r = await call(client, "preview_payment", { payee: LOOKALIKE, amount: "0.05", invoice: `mcp-test-${Date.now()}` });
ok("preview_payment: a lookalike would be refused, with a warning", r.json?.would === "refuse" && r.json.lookalike?.of === dataShop && /would refuse it anyway/.test(r.json.warning), r.body);

r = await call(client, "preview_payment", { payee: dataShop, amount: "5", invoice: `mcp-test-${Date.now()}` });
ok("preview_payment: over the per-payment cap would be refused", r.json?.would === "refuse" && r.json.reason === "OverPerPaymentCap", r.body);

r = await call(client, "preview_payment", { payee: dataShop, amount: "lots", invoice: "x" });
ok("preview_payment: a bad amount is an error", r.isError, r.body);
await client.close();

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
