#!/usr/bin/env node
// Hand-written mutation testing for the vault and the Sentinel. Node 22, no dependencies.
//
//   node tools/mutation-test.mjs            full suite for every mutant (invariant runs as in foundry.toml)
//   node tools/mutation-test.mjs --quick    FOUNDRY_INVARIANT_RUNS=16: faster, for iterating on tests
//   node tools/mutation-test.mjs --only M07,M12
//   node tools/mutation-test.mjs --json out.json
//   node tools/mutation-test.mjs --without Coverage.t.sol   leave a test file out (to measure what it adds)
//
// Each mutant is one deliberate bug a reviewer would worry about (an off-by-one in a cap, a dropped check).
// It is applied by exact source snippet, so if the contract changes and a snippet no longer matches, the
// script stops instead of silently testing nothing. A mutant is KILLED when `forge test` fails with it.
//
// The real contracts/src is never written to. The script copies src/, test/ and foundry.toml into a temporary
// workspace (lib/ is used in place through absolute remappings), mutates the copy, and restores the copy after
// every mutant in a `finally`. At the end it checks that the SHA-256 of every file in contracts/src is the
// same as before the run, and that the copy was restored byte for byte.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRACTS = path.join(ROOT, "contracts");
const VAULT = "src/TwinSealVault.sol";
const SENTINEL = "src/Sentinel.sol";

// ------------------------------------------------------------------ the mutants
// `find` must occur exactly once in `file`. `replace` is what a buggy version would say instead.
const MUTANTS = [
  {
    id: "M01", file: VAULT, what: "per-payment cap off by one (`>` to `>=`)",
    find: "if (amount > s.perPaymentCap) return (Reason.OverPerPaymentCap, false);",
    replace: "if (amount >= s.perPaymentCap) return (Reason.OverPerPaymentCap, false);",
  },
  {
    id: "M02", file: VAULT, what: "daily cap off by one (`>` to `>=`)",
    find: "+ uint256(amount) > s.dailyCap)",
    replace: "+ uint256(amount) >= s.dailyCap)",
  },
  {
    id: "M03", file: VAULT, what: "total cap off by one (`>` to `>=`)",
    find: "if (uint256(s.spentTotal) + amount > s.totalCap)",
    replace: "if (uint256(s.spentTotal) + amount >= s.totalCap)",
  },
  {
    id: "M04", file: VAULT, what: "open (unlisted payee) per-payment cap off by one",
    find: "if (amount > s.openCap) return (Reason.OverOpenCap, false);",
    replace: "if (amount >= s.openCap) return (Reason.OverOpenCap, false);",
  },
  {
    id: "M05", file: VAULT, what: "open daily cap off by one",
    find: "+ uint256(amount) > s.openDailyCap)",
    replace: "+ uint256(amount) >= s.openDailyCap)",
  },
  {
    id: "M06", file: VAULT, what: "a flagged unlisted payee is no longer refused (flags != 0 check dropped)",
    find: "if (flags != 0) return (Reason.FlaggedPayee, false);",
    replace: "if (flags != 0 && false) return (Reason.FlaggedPayee, false);",
  },
  {
    id: "M07", file: VAULT, what: "vouches can outvote a flag",
    find: "if (flags != 0) return (Reason.FlaggedPayee, false);",
    replace: "if (flags > vouches) return (Reason.FlaggedPayee, false);",
  },
  {
    id: "M08", file: VAULT, what: "revokeAll (epoch) no longer stops a mandate",
    find: "if (s.revoked || s.epoch != _accounts[s.owner].epoch) return (Reason.Revoked, false);",
    replace: "if (s.revoked) return (Reason.Revoked, false);",
  },
  {
    id: "M09", file: VAULT, what: "revoke (one mandate) no longer stops it",
    find: "if (s.revoked || s.epoch != _accounts[s.owner].epoch) return (Reason.Revoked, false);",
    replace: "if (s.epoch != _accounts[s.owner].epoch) return (Reason.Revoked, false);",
  },
  {
    id: "M10", file: VAULT, what: "expiry skipped: an expired mandate still pays",
    find: "if (block.timestamp > s.validUntil) return (Reason.Expired, false);",
    replace: "",
  },
  {
    id: "M11", file: VAULT, what: "DuplicateRef check skipped: the same invoice can be paid twice",
    find: "if (ref != bytes32(0) && refState[s.owner][payee][ref] != 0) return (Reason.DuplicateRef, false);",
    replace: "",
  },
  {
    id: "M12", file: VAULT, what: "flagPayee without hasPaid: any wallet can flag any payee",
    find: "if (!hasPaid[msg.sender][payee]) revert NeverPaid();",
    replace: "",
  },
  {
    id: "M13", file: VAULT, what: "approve without the owner check: anyone can release a held payment",
    find: "if (p.status != 1) revert NotWaiting();\n        MandateState storage s = _mandates[p.mandateId];\n        if (s.owner != msg.sender) revert NotOwner();\n        s.held--;\n        // the request's own ref",
    replace: "if (p.status != 1) revert NotWaiting();\n        MandateState storage s = _mandates[p.mandateId];\n        s.held--;\n        // the request's own ref",
  },
  {
    id: "M14", file: VAULT, what: "approve skips the re-check: a held payment is paid even if the mandate no longer allows it",
    find: "(Reason r,) = _check(s, p.mandateId, p.payee, p.amount, bytes32(0), true);",
    replace: "Reason r = Reason.None;",
  },
  {
    id: "M15", file: VAULT, what: "createMandate skips the ML-DSA-65 check: ECDSA alone grants spending power",
    find: "if (!_pqValid(acct.pqKey, mandateId, pqSig)) revert BadPqSignature();",
    replace: "",
  },
  {
    id: "M16", file: VAULT, what: "withdraw skips the ML-DSA-65 check: a stolen wallet drains the vault",
    find: "if (!_pqValid(acct.pqKey, digest, pqSig)) revert BadPqSignature();\n        if (acct.balance < amount)",
    replace: "if (acct.balance < amount)",
  },
  {
    id: "M17", file: VAULT, what: "daily window measured in hours instead of days",
    find: "bool sameDay = s.day == block.timestamp / 1 days;",
    replace: "bool sameDay = s.day == block.timestamp / 1 hours;",
  },
  {
    id: "M18", file: VAULT, what: "approval threshold off by one: a payment equal to it waits",
    find: "if (!approving && amount > s.approvalThreshold) hold = true;",
    replace: "if (!approving && amount >= s.approvalThreshold) hold = true;",
  },
  {
    id: "M19", file: VAULT, what: "open-spending trust off by one: one vouch too many is needed",
    find: "hold = !approving && vouches < s.openTrust;",
    replace: "hold = !approving && vouches <= s.openTrust;",
  },
  {
    id: "M20", file: SENTINEL, what: "flagging no longer takes back the same owner's vouch",
    find: "if (st & VOUCH != 0) r.vouches--;",
    replace: "",
  },
  {
    id: "M21", file: VAULT, what: "a verifier that reverts is taken as a valid ML-DSA-65 signature (fail open)",
    find: "} catch {\n            return false;",
    replace: "} catch {\n            return true;",
  },
  {
    id: "M22", file: VAULT, what: "check() view ignores a full approval queue (says 'would wait' when agentPay refuses)",
    find: "if (hold && s.held >= MAX_HELD) return (2, Reason.TooManyHeld);",
    replace: "",
  },
  {
    id: "M23", file: VAULT, what: "key rotation without the current ML-DSA-65 key: a stolen wallet swaps the PQ key",
    find: "if (acct.pqKey.length != 0 && !_pqValid(acct.pqKey, digest, currentKeySig)) revert BadPqSignature();",
    replace: "",
  },
  {
    id: "M24", file: VAULT, what: "rejectAndFlag may flag a payee on the owner's own list",
    find: "if (p.status == 1 && isPayee[p.mandateId][p.payee]) revert PayeeListed();",
    replace: "",
  },
  {
    id: "M25", file: SENTINEL, what: "status(): a tie between flags and vouches reads as Disputed, not Flagged",
    find: "return r.flags >= r.vouches ? Status.Flagged : Status.Disputed;",
    replace: "return r.flags > r.vouches ? Status.Flagged : Status.Disputed;",
  },
];

// ------------------------------------------------------------------ helpers

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const onlyArg = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const jsonOut = args.includes("--json") ? path.resolve(args[args.indexOf("--json") + 1]) : null;
const withoutArg = args.includes("--without") ? args[args.indexOf("--without") + 1] : null;
const without = new Set(withoutArg ? withoutArg.split(",") : []);
const only = onlyArg ? new Set(onlyArg.split(",")) : null;

const sha = (buf) => createHash("sha256").update(buf).digest("hex");
const fwd = (p) => p.split(path.sep).join("/");

function hashTree(dir) {
  const out = {};
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!e.isFile()) continue;
    const full = path.join(e.parentPath ?? e.path, e.name);
    out[fwd(path.relative(dir, full))] = sha(fs.readFileSync(full));
  }
  return out;
}

function occurrences(hay, needle) {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1; i = hay.indexOf(needle, i + 1)) n++;
  return n;
}

function die(msg) {
  console.error(`mutation-test: ${msg}`);
  process.exit(2);
}

// ------------------------------------------------------------------ check every snippet before doing anything

const originals = {};
for (const f of [VAULT, SENTINEL]) {
  // keep the file's own line endings: normalise only for matching, then map back
  originals[f] = fs.readFileSync(path.join(CONTRACTS, f), "utf8");
}
const eol = (f) => (originals[f].includes("\r\n") ? "\r\n" : "\n");
const selected = MUTANTS.filter((m) => !only || only.has(m.id));
if (selected.length === 0) die("no mutant selected");
for (const m of selected) {
  const find = m.find.replaceAll("\n", eol(m.file));
  const n = occurrences(originals[m.file], find);
  if (n !== 1) die(`${m.id}: snippet found ${n} times in ${m.file} (must be exactly once):\n  ${m.find}`);
}

const srcBefore = hashTree(path.join(CONTRACTS, "src"));

// ------------------------------------------------------------------ temporary workspace

const work = fs.mkdtempSync(path.join(os.tmpdir(), "twinseal-mutation-"));
fs.cpSync(path.join(CONTRACTS, "src"), path.join(work, "src"), { recursive: true });
fs.cpSync(path.join(CONTRACTS, "test"), path.join(work, "test"), {
  recursive: true,
  filter: (p) => !without.has(path.basename(p)),
});
const suites = fs.readdirSync(path.join(work, "test")).filter((f) => f.endsWith(".sol"));
console.log(`test files: ${suites.join(", ")}${without.size ? ` (left out: ${[...without].join(", ")})` : ""}`);
const lib = fwd(path.join(CONTRACTS, "lib"));
const toml = fs
  .readFileSync(path.join(CONTRACTS, "foundry.toml"), "utf8")
  .replace(/^libs = .*$/m, `libs = ["${lib}"]`)
  .replace(/"@openzeppelin\/contracts\/=lib\//, `"@openzeppelin/contracts/=${lib}/`)
  .replace(/"forge-std\/=lib\//, `"forge-std/=${lib}/`);
if (!toml.includes(`=${lib}/openzeppelin-contracts`) || !toml.includes(`=${lib}/forge-std`)) {
  die("could not rewrite the remappings in foundry.toml for the temporary workspace");
}
fs.writeFileSync(path.join(work, "foundry.toml"), toml);
const workBefore = hashTree(path.join(work, "src"));

function forgeTest() {
  const env = { ...process.env };
  if (quick) env.FOUNDRY_INVARIANT_RUNS = "16";
  const t0 = Date.now();
  const r = spawnSync("forge", ["test", "--fail-fast"], {
    cwd: work,
    env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    shell: process.platform === "win32",
  });
  const out = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const compileError = /Compiler run failed|Error \(\d+\)|ParserError|TypeError:/.test(out);
  const failing = [...out.matchAll(/\[FAIL[^\]]*\]\s+(\S+)/g)].map((x) => x[1].replace(/\(.*$/, ""));
  return { ok: r.status === 0, compileError, failing, secs: (Date.now() - t0) / 1000, out };
}

// ------------------------------------------------------------------ run

const results = [];
let exitCode = 0;
let fatal = null;
try {
  process.stdout.write(`baseline (unmutated copy in ${work}) ... `);
  const base = forgeTest();
  if (!base.ok) {
    console.log("FAILED");
    console.log(base.out.slice(-4000));
    throw new Error("the unmutated suite does not pass; fix that first");
  }
  console.log(`passes (${base.secs.toFixed(0)}s)`);

  for (const m of selected) {
    const target = path.join(work, m.file);
    const original = fs.readFileSync(target, "utf8");
    try {
      const nl = eol(m.file);
      fs.writeFileSync(target, original.replace(m.find.replaceAll("\n", nl), m.replace.replaceAll("\n", nl)));
      process.stdout.write(`${m.id} ${m.what} ... `);
      const r = forgeTest();
      const status = r.compileError ? "INVALID" : r.ok ? "SURVIVED" : "KILLED";
      const by = r.failing[0] ?? "";
      console.log(`${status}${by ? ` by ${by}` : ""} (${r.secs.toFixed(0)}s)`);
      results.push({ id: m.id, file: m.file, what: m.what, status, killedBy: by, secs: r.secs });
      if (r.compileError) console.log(r.out.slice(-3000));
    } finally {
      fs.writeFileSync(target, original);
    }
  }
} catch (e) {
  fatal = e;
} finally {
  const workAfter = hashTree(path.join(work, "src"));
  const restored = JSON.stringify(workAfter) === JSON.stringify(workBefore);
  const srcAfter = hashTree(path.join(CONTRACTS, "src"));
  const untouched = JSON.stringify(srcAfter) === JSON.stringify(srcBefore);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`\nworkspace copy restored after every mutant: ${restored ? "yes" : "NO"}`);
  console.log(`contracts/src SHA-256 unchanged: ${untouched ? "yes" : "NO"}`);
  if (!restored || !untouched) exitCode = 3;
}
if (fatal) die(fatal.message);

const killed = results.filter((r) => r.status === "KILLED").length;
const invalid = results.filter((r) => r.status === "INVALID").length;
const valid = results.length - invalid;
console.log("\n| Mutant | File | Mutation | Result | Killed by |");
console.log("|---|---|---|---|---|");
for (const r of results) {
  console.log(`| ${r.id} | ${path.basename(r.file)} | ${r.what} | ${r.status.toLowerCase()} | ${r.killedBy ? `\`${r.killedBy}\`` : ""} |`);
}
const rate = valid ? ((100 * killed) / valid).toFixed(1) : "0";
console.log(`\nKilled ${killed} of ${valid} (${rate}%)${invalid ? `, ${invalid} did not compile` : ""}${quick ? " [--quick]" : ""}`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ quick, killed, valid, rate: Number(rate), results }, null, 2));
if (exitCode) process.exit(exitCode);
if (invalid || killed < valid) process.exit(1);
