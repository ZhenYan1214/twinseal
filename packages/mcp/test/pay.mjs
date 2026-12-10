// Sends one payment through the MCP `pay` tool, to an address that is on nobody's list. The vault must refuse it,
// in a transaction that succeeds. Needs the mandate's agent key (a TEST key) and a little gas:
//   TWINSEAL_MANDATE_ID=0x… TWINSEAL_AGENT_KEY=0x… node test/pay.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
if (!process.env.TWINSEAL_MANDATE_ID || !process.env.TWINSEAL_AGENT_KEY) {
  console.error("Set TWINSEAL_MANDATE_ID and TWINSEAL_AGENT_KEY (a test key).");
  process.exit(1);
}
const client = new Client({ name: "twinseal-mcp-pay-test", version: "0.1.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [join(here, "../src/server.js")], env: process.env, stderr: "ignore" }));
const tools = (await client.listTools()).tools.map((t) => t.name).sort().join();
const r = await client.callTool({
  name: "pay",
  arguments: { payee: "0x000000000000000000000000000000000000dEaD", amount: "0.01", invoice: `mcp-pay-test-${Date.now()}`, memo: "MCP test: a stranger" },
});
await client.close();
const body = r.content?.[0]?.text ?? "";
console.log("tools:", tools);
console.log("pay:", body);
const pass = tools === "check_payee,pay,preview_payment" && !r.isError && JSON.parse(body).result === "refused";
console.log(pass ? "ok: the vault refused, on chain" : "FAIL");
process.exit(pass ? 0 : 1);
