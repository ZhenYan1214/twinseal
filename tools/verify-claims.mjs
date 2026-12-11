#!/usr/bin/env node
// Checks every transaction the README links against Aevum testnet itself:
// each one must have succeeded and emitted exactly the outcome the table claims
// (Paid, Refused with that reason, Held, Flagged, ...). It also checks that the
// deployed vault is wired to the Sentinel and tUSD8 listed in deployments/44005.json,
// and that the explorer reports their source as verified.
//
//   node tools/verify-claims.mjs              # README.md
//   node tools/verify-claims.mjs docs/DETAILS.md README.md
//
// No install needed: Node 22+, plain JSON-RPC. Exits 1 if any claim fails.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RPC = process.env.AEVUM_RPC ?? "https://rpc-test.qday.info";
const EXPLORER = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(join(ROOT, "deployments/44005.json"), "utf8"));

const TOPIC = {
  Paid: "0x448dfdef0db9d0a3bcf099d6d382c8ec2a683405657ff8f81fb8a352bf3e9616",
  Refused: "0xc438eda6b2589e6c815677cec1de4da92780c7c3d1f869cdfe34dce710ea7b18",
  ApprovalRequested: "0x66fd44cd0436a327586704f7a5f00766cf1390926a97c41ef48729388add4b44",
  MandateCreated: "0xff4499db9e40d9adaf3d69ec532cd09991d8de9e3a7b7f050e3f2940c947aa6b",
  PqKeySet: "0x1ced7343f9bfd421d027ffec258878a23299e73022abf923efbbc1e21e315617",
  Flagged: "0x20acdc90320888c3dd52cf9f964443adf6a9f8eb0de74791cd4cc32230e4c7ef",
};
// TwinSealVault.Reason, in declaration order.
const REASONS = [
  "None", "Revoked", "Expired", "PayeeNotAllowed", "OverPerPaymentCap", "OverDailyCap", "OverTotalCap",
  "InsufficientBalance", "ZeroAmount", "DuplicateRef", "TooManyHeld", "FlaggedPayee", "OverOpenCap", "OverOpenDailyCap",
];
const VAULTS = [dep.vault, ...(dep.previousVaults ?? [])].map((a) => a.toLowerCase());
const SENTINEL = dep.sentinel.toLowerCase();

let id = 0;
async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  const j = await res.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
const call = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);
const word = (hex, i) => BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64));
const addr = (word32) => "0x" + word32.slice(-40).toLowerCase();

/** What a table row's answer column (or a link's text) says the transaction did. */
function expectation(text) {
  let m;
  if ((m = /^Refused\s*·\s*(\w+)/.exec(text))) return { event: "Refused", reason: m[1] };
  if (/^Paid\b/.test(text)) return { event: "Paid" };
  if (/^Held\b/.test(text)) return { event: "ApprovalRequested" };
  if (/flag recorded|becomes a flag/i.test(text)) return { event: "Flagged" };
  if (/mandate created|create a mandate/i.test(text)) return { event: "MandateCreated" };
  if (/register it with a proof of possession|post-quantum key set/i.test(text)) return { event: "PqKeySet" };
  return { event: null };
}

/** Every linked transaction in a markdown file, with the claim next to it. */
function claims(file) {
  const out = [];
  for (const line of readFileSync(join(ROOT, file), "utf8").split(/\r?\n/)) {
    const txs = [...line.matchAll(/\[([^\]]*)\]\(https:\/\/explorer-test\.qday\.info\/tx\/(0x[0-9a-fA-F]{64})\)/g)];
    if (!txs.length) continue;
    const cells = line.startsWith("|") ? line.split("|").map((c) => c.trim()) : null;
    for (const [, label, hash] of txs) {
      // In a table the claim is the cell before the link; elsewhere it is the link text.
      const claim = cells ? cells[cells.findIndex((c) => c.includes(hash)) - 1] : label.replace(/`/g, "");
      const step = cells ? cells[1] : label.replace(/`/g, "");
      out.push({ file, hash: hash.toLowerCase(), step, claim, ...expectation(claim) });
    }
  }
  return out;
}

async function checkTx(c) {
  const r = await rpc("eth_getTransactionReceipt", [c.hash]);
  if (!r) return { ok: false, why: "not found on chain" };
  if (r.status !== "0x1") return { ok: false, why: "transaction reverted" };
  const gas = Number(r.gasUsed);
  if (!c.event) return { ok: true, why: "succeeded", gas };
  const logs = r.logs.filter((l) => l.topics[0] === TOPIC[c.event]);
  const fromUs = logs.filter((l) => (c.event === "Flagged" ? l.address.toLowerCase() === SENTINEL : VAULTS.includes(l.address.toLowerCase())));
  if (!fromUs.length) return { ok: false, why: `no ${c.event} event from the vault or Sentinel`, gas };
  if (c.event === "Refused") {
    const got = REASONS[Number(word(fromUs[0].data, 2))];
    if (got !== c.reason) return { ok: false, why: `Refused(${got}), table says ${c.reason}`, gas };
    return { ok: true, why: `Refused(${got}), nothing moved`, gas };
  }
  if (c.event === "Paid") return { ok: true, why: `Paid ${Number(word(fromUs[0].data, 0)) / 1e6} tUSD8`, gas };
  if (c.event === "Flagged") return { ok: true, why: `Flagged, ${Number(word(fromUs[0].data, 1))} flag(s) on record`, gas };
  const say = { ApprovalRequested: "Held for the owner, nothing moved", PqKeySet: "ML-DSA-65 key registered", MandateCreated: "Mandate created (ECDSA + ML-DSA-65 checked)" };
  return { ok: true, why: say[c.event] ?? c.event, gas };
}

async function checkContracts() {
  const rows = [];
  const sentinel = addr(await call(dep.vault, "0xf58c251c"));
  rows.push([sentinel === SENTINEL, `vault reads the Sentinel at ${dep.sentinel}`]);
  const token = addr(await call(dep.vault, "0xfc0c546a"));
  rows.push([token === dep.token.toLowerCase(), `vault holds the real tUSD8 at ${dep.token}`]);
  for (const [name, a] of [["vault", dep.vault], ["Sentinel", dep.sentinel], ["ML-DSA-65 verifier", dep.pqVerifier]]) {
    let verified = false;
    try {
      const j = await fetch(`${EXPLORER}/api/v2/smart-contracts/${a}`).then((r) => r.json());
      verified = Boolean(j.is_verified);
    } catch {}
    rows.push([verified, `${name} source verified on the explorer`]);
  }
  return rows;
}

const files = process.argv.slice(2).length ? process.argv.slice(2) : ["README.md"];
const all = files.flatMap(claims).filter((c, i, a) => a.findIndex((d) => d.hash === c.hash) === i);
let failed = 0;

console.log(`Aevum testnet (chain 44005) via ${RPC}\n`);
for (const [ok, what] of await checkContracts()) {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}`);
}
console.log(`\n${all.length} linked transactions in ${files.join(", ")}:\n`);
for (const c of all) {
  let res;
  try {
    res = await checkTx(c);
  } catch (e) {
    res = { ok: false, why: e.message };
  }
  if (!res.ok) failed++;
  const gas = res.gas ? `${res.gas.toLocaleString("en-US")} gas` : "";
  console.log(`${res.ok ? "ok  " : "FAIL"}  ${c.hash.slice(0, 10)}…  ${c.step.slice(0, 58).padEnd(58)}  ${res.why}  ${gas}`);
}
console.log(failed ? `\n${failed} claim(s) did not match the chain.` : `\nEvery claim matches the chain.`);
process.exit(failed ? 1 : 0);
