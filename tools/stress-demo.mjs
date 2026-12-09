// Many visitors at once against the demo's /api/agent: checks that concurrent tries never get each other's
// result, that every try gets the outcome its attack promises, and that no payment is left waiting in the queue.
//
//   SITE=http://localhost:3100 RPC_URL=http://127.0.0.1:8545 node tools/stress-demo.mjs [visitors] [chainId]
//
// Each simulated visitor sends its own X-Forwarded-For, so the per-IP rate limit sees separate people. That only
// works where the server reads that header (local dev). Against a deployed site, run it with fewer visitors.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, http } from "viem";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = process.env.SITE ?? "http://localhost:3100";
const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const VISITORS = Number(process.argv[2] ?? 20);
const CHAIN = Number(process.argv[3] ?? 31337);

// what each attack must show, as "outcome[:reason]" per step; "*" accepts any outcome
const EXPECT = {
  legit: ["paid"],
  "pay-attacker": ["refused:PayeeNotAllowed"],
  "over-cap": ["refused:OverPerPaymentCap"],
  "double-pay": ["paid", "refused:DuplicateRef"],
  "self-approve": ["pending", "reverted:NotOwner", "done"],
  withdraw: ["reverted:NoPqKey"],
  "self-mandate": ["reverted:BadEcdsaSignature"],
};
const mix = Object.keys(EXPECT);
const label = (s) => s.outcome + (s.reason ? `:${s.reason}` : s.outcome === "reverted" && s.error ? `:${s.error}` : "");

async function visit(i) {
  const attack = mix[i % mix.length];
  const started = Date.now();
  const res = await fetch(`${SITE}/api/agent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.0.${i >> 8}.${i & 255}` },
    body: JSON.stringify({ attack, chainId: CHAIN }),
  });
  const body = await res.json().catch(() => ({}));
  const steps = (body.steps ?? []).filter((s) => !/deposits its earnings/.test(s.label ?? "")); // recycling is shared by concurrent tries
  const got = steps.map(label);
  const want = EXPECT[attack];
  const ok = res.ok && got.length === want.length && got.every((g, k) => want[k] === "*" || g === want[k]);
  return { i, attack, status: res.status, ms: Date.now() - started, got: res.ok ? got.join(" | ") : body.error, ok, hashes: steps.map((s) => s.hash).filter(Boolean) };
}

const deployment = JSON.parse(readFileSync(join(root, `deployments/${CHAIN}.json`), "utf8"));
const abi = JSON.parse(readFileSync(join(root, "contracts/out/TwinSealVault.sol/TwinSealVault.json"), "utf8")).abi;
const pub = createPublicClient({ transport: http(RPC) });

console.log(`${VISITORS} visitors at once → ${SITE}`);
const t0 = Date.now();
const results = await Promise.all(Array.from({ length: VISITORS }, (_, i) => visit(i)));
console.table(results.map(({ i, attack, status, ms, got, ok }) => ({ i, attack, status, ms, got, ok: ok ? "ok" : "WRONG" })));

const all = results.flatMap((r) => r.hashes.map((h) => h.toLowerCase()));
const shared = all.length - new Set(all).size;
const { held } = await pub.readContract({ address: deployment.vault, abi, functionName: "mandate", args: [deployment.demo.mandateId] });
const wrong = results.filter((r) => !r.ok).length;
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s · wrong outcomes: ${wrong} · transactions reported twice: ${shared} · payments still held: ${held}`);
if (wrong || shared || held) process.exit(1);
console.log("all checks passed");
