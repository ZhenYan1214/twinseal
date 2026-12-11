#!/usr/bin/env node
// Runs ML-DSA-65 test vectors through the verifier that is deployed on Aevum testnet: not a local copy, the
// contract TwinSeal's vault calls for every owner signature, through both of its entry points.
//
//   pnpm --filter @twinseal/pq nist-onchain          # all vectors
//   pnpm --filter @twinseal/pq nist-onchain -- 5     # the first 5 KAT vectors only
//
// Three sets:
//  - NIST ACVP sigVer, ML-DSA-65, external/pure interface with a context string: 15 cases, 3 valid and 12 that
//    must fail (modified message, commitment, response z, hint). Each must give exactly the expected answer.
//  - The pq-crystals reference KAT (PQCsignKAT_Dilithium3.rsp, FIPS 204): 100 valid signatures, which must verify;
//    each is also checked with one byte of the message flipped, which must not.
//  - The vault's own path: `verify(pk, bytes32 digest, sig)`, the 3-argument entry point TwinSealVault calls for
//    every owner seal (FIPS 204 pure ML-DSA, empty context, over a 32-byte digest). For each of the 100 KAT keys a
//    32-byte digest is signed here with that key's published secret key; the verifier must return its selector for
//    the signature and 0xffffffff when the digest is changed.
//
// Everything is an eth_call: no transaction, no gas, no key. The verifier reads a public key from two SSTORE2
// contracts (setKey's output); uploading 115 keys would cost about 1 billion gas, so the call places each key's
// two halves at two unused addresses with eth_call's state override, exactly as setKey would have written them
// (0x00 || data). The verifier's own code, and its Keccak helper, are the ones on chain.
//
// Exits 1 if any vector gives the wrong answer.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Interface, keccak256, toUtf8Bytes } from "ethers";
import { publicKeyToBlob65, hexToBytes, bytesToHex, sign, verify as verifyOffChain } from "../src/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const KAT = join(ROOT, "contracts/lib/ETHDILITHIUM/test/KAT");
const RPC = process.env.AEVUM_RPC ?? "https://rpc-test.qday.info";
const EXPLORER = "https://explorer-test.qday.info";
const dep = JSON.parse(readFileSync(join(ROOT, "deployments/44005.json"), "utf8"));
const VERIFIER = dep.pqVerifier;
const limit = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? Infinity);

const iface = new Interface(["function verify(bytes pk, bytes m, bytes signature, bytes ctx) view returns (bool)"]);
const vaultIface = new Interface(["function verify(bytes pk, bytes32 m, bytes signature) view returns (bytes4)"]);
const SELECTOR = vaultIface.getFunction("verify").selector;
const HALF = 20160 * 2; // hex chars per key half
const PTR = ["0x00000000000000000000000000000000005eA1A0", "0x00000000000000000000000000000000005eA1A1"];

let id = 0;
async function rpc(method, params) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        signal: AbortSignal.timeout(60_000),
      });
      const j = await res.json();
      if (j.error) throw Object.assign(new Error(j.error.message), { rpcError: j.error });
      return j.result;
    } catch (e) {
      if (e.rpcError || attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
    }
  }
}

const blobs = new Map();
function keyBlob(pkHex) {
  let b = blobs.get(pkHex);
  if (!b) blobs.set(pkHex, (b = publicKeyToBlob65(hexToBytes(pkHex)).slice(2)));
  return b;
}

/** The deployed verifier's answer: true, false, or "revert: …". With digest32, the vault's 3-argument entry point:
 *  true when it returns its selector, false when it returns 0xffffffff. */
async function verifyOnChain(pkHex, msgHex, sigHex, ctxHex, digest32 = false) {
  const blob = keyBlob(pkHex);
  const pk = "0x" + PTR.map((a) => a.slice(2).toLowerCase()).join("");
  const data = digest32
    ? vaultIface.encodeFunctionData("verify", [pk, "0x" + msgHex, "0x" + sigHex])
    : iface.encodeFunctionData("verify", [pk, "0x" + msgHex, "0x" + sigHex, "0x" + ctxHex]);
  const override = {
    [PTR[0]]: { code: "0x00" + blob.slice(0, HALF) },
    [PTR[1]]: { code: "0x00" + blob.slice(HALF, 2 * HALF) },
  };
  try {
    const out = await rpc("eth_call", [{ to: VERIFIER, data, gas: "0x5F5E100" }, "latest", override]);
    if (!digest32) return iface.decodeFunctionResult("verify", out)[0];
    const r = vaultIface.decodeFunctionResult("verify", out)[0];
    return r === SELECTOR ? true : r === "0xffffffff" ? false : `returned ${r}`;
  } catch (e) {
    return `revert: ${e.message}`;
  }
}

const strip = (h) => (h ?? "").replace(/^0x/, "").toLowerCase();
const results = [];
async function check(set, name, expected, pk, msg, sig, ctx, digest32 = false) {
  const got = await verifyOnChain(pk, msg, sig, ctx, digest32);
  const ok = got === expected;
  results.push({ set, name, expected, got, ok });
  process.stdout.write(ok ? "." : "X");
  if (!ok) process.stdout.write(`\n  ${set} ${name}: expected ${expected}, got ${got}\n`);
}

// Is the verifier really there?
const code = await rpc("eth_getCode", [VERIFIER, "latest"]);
if (!code || code === "0x") throw new Error(`no code at ${VERIFIER}`);
const chainId = parseInt(await rpc("eth_chainId", []), 16);
const block = parseInt(await rpc("eth_blockNumber", []), 16);
console.log(`ML-DSA-65 verifier ${VERIFIER} on chain ${chainId}, block ${block} (${(code.length - 2) / 2} bytes of code)`);
console.log(`${EXPLORER}/address/${VERIFIER}?tab=contract\n`);

// 1. NIST ACVP sigVer: the group with the external interface, pure (no pre-hash) and a context string.
const acvp = JSON.parse(readFileSync(join(KAT, "ACVP_ML-DSA-65_sigVer-FIPS204.json"), "utf8"));
const group = acvp.testGroups.find((g) => g.signatureInterface === "external" && g.preHash === "pure");
process.stdout.write(`NIST ACVP sigVer (tgId ${group.tgId}), ${group.tests.length} cases `);
for (const t of group.tests) {
  await check("ACVP", `tcId ${t.tcId} (${t.reason})`, t.testPassed, strip(t.pk), strip(t.message), strip(t.signature), strip(t.context));
}
console.log();

// 2. pq-crystals reference KAT: sm = signature || message, empty context.
const rsp = readFileSync(join(KAT, "PQCsignKAT_Dilithium3.rsp"), "utf8");
const kats = rsp.split(/\n(?=count = )/).filter((b) => b.startsWith("count")).map((b) => {
  const f = Object.fromEntries(b.split("\n").map((l) => l.split(" = ")).filter((p) => p.length === 2).map(([k, v]) => [k.trim(), v.trim()]));
  return { count: Number(f.count), pk: strip(f.pk), sk: strip(f.sk), msg: strip(f.msg), sig: strip(f.sm).slice(0, 3309 * 2) };
}).slice(0, limit);
process.stdout.write(`pq-crystals KAT, ${kats.length} keys, each valid and with a flipped message bit `);
for (const k of kats) {
  await check("KAT", `count ${k.count}`, true, k.pk, k.msg, k.sig, "");
  const bad = k.msg.length ? (parseInt(k.msg.slice(0, 2), 16) ^ 1).toString(16).padStart(2, "0") + k.msg.slice(2) : "00";
  await check("KAT", `count ${k.count}, message changed`, false, k.pk, bad, k.sig, "");
}
console.log();

// 3. The vault's path: verify(pk, bytes32, sig), as TwinSealVault._pqValid calls it.
process.stdout.write(`Vault entry point verify(pk, bytes32, sig), ${kats.length} KAT keys, a signed digest and a changed one `);
for (const k of kats) {
  const digest = keccak256(toUtf8Bytes(`twinseal nist-onchain ${k.count}`)).slice(2);
  const sig = sign(hexToBytes(digest), hexToBytes(k.sk));
  if (!verifyOffChain(sig, hexToBytes(digest), hexToBytes(k.pk))) throw new Error(`off-chain signature for count ${k.count} does not verify`);
  const sigHex = bytesToHex(sig).replace(/^0x/, "");
  await check("vault path", `count ${k.count}`, true, k.pk, digest, sigHex, "", true);
  const bad = (parseInt(digest.slice(0, 2), 16) ^ 1).toString(16).padStart(2, "0") + digest.slice(2);
  await check("vault path", `count ${k.count}, digest changed`, false, k.pk, bad, sigHex, "", true);
}
console.log("\n");

const failed = results.filter((r) => !r.ok);
const valid = results.filter((r) => r.expected === true);
const invalid = results.filter((r) => r.expected === false);
console.log(`${results.length} vectors through the deployed verifier: ${valid.filter((r) => r.ok).length}/${valid.length} valid signatures accepted, ${invalid.filter((r) => r.ok).length}/${invalid.length} invalid ones rejected.`);
if (failed.length) {
  console.log(`${failed.length} gave the wrong answer.`);
  process.exit(1);
}
console.log("Every vector gave the expected answer.");
