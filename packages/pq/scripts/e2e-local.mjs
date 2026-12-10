// End-to-end check of the real post-quantum path on a local Shanghai chain:
// Keccak helper + ML-DSA-65 verifier (Shanghai port) + TwinSealVault, real ML-DSA-65 keys and
// signatures from @noble/post-quantum, real ECDSA signatures.
//
//   anvil --hardfork shanghai            (terminal 1)
//   pnpm --filter @twinseal/pq e2e          (terminal 2)
//
// RPC_URL and DEPLOYER_KEY can point it elsewhere (for example a local fork of Aevum on port 8555).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ethers } from "ethers";
import { keygen, sign, verify, publicKeyToBlob65 } from "../src/index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
// anvil's public test keys: local chains only
const KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
];

const provider = new ethers.JsonRpcProvider(RPC, undefined, { cacheTimeout: -1 });
const ownerKey = new ethers.Wallet(KEYS[1]);
const deployer = new ethers.NonceManager(new ethers.Wallet(process.env.DEPLOYER_KEY ?? KEYS[0], provider));
const owner = new ethers.NonceManager(new ethers.Wallet(KEYS[1], provider));
owner.address = ownerKey.address;
const agent = new ethers.NonceManager(new ethers.Wallet(KEYS[2], provider));
agent.address = new ethers.Wallet(KEYS[2]).address;
const shopA = ethers.getAddress("0x000000000000000000000000000000000000a11a");
const shopB = ethers.getAddress("0x000000000000000000000000000000000000b22b");
const attacker = ethers.getAddress("0x000000000000000000000000000000000000bad0");

const artifact = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const gasLog = [];
async function send(label, txPromise) {
  const tx = await txPromise;
  const r = await tx.wait();
  gasLog.push([label, r.gasUsed.toString(), r.status === 1 ? "ok" : "REVERTED"]);
  return r;
}
async function deploy(label, art, args, from = deployer) {
  const f = new ethers.ContractFactory(art.abi, art.bytecode.object ?? art.bytecode, from);
  const c = await f.deploy(...args);
  const r = await c.deploymentTransaction().wait();
  gasLog.push([label, r.gasUsed.toString(), "ok"]);
  return c;
}

// 1. Keccak-f[1600] helper (raw runtime from fireblocks-labs, bound by code hash in the verifier)
const runtime = readFileSync(join(root, "contracts/lib/ETHDILITHIUM/test/f1600_170.hex"), "utf8").trim().replace(/^0x/, "");
const len = runtime.length / 2;
const initCode = "0x61" + len.toString(16).padStart(4, "0") + "8061000b5f395ff3" + runtime;
const hr = await send("deploy Keccak helper", deployer.sendTransaction({ data: initCode }));
const helper = hr.contractAddress;

// 2. ML-DSA-65 verifier (Shanghai port) and the vault
const verifierArt = artifact("contracts/lib/ETHDILITHIUM/out/ZKNOX_dilithium65.sol/ZKNOX_dilithium65.json");
const verifier = await deploy("deploy ML-DSA-65 verifier", verifierArt, [helper]);
const token = await deploy("deploy MockUSD8", artifact("contracts/out/MockUSD8.sol/MockUSD8.json"), []);
const vaultArt = artifact("contracts/out/TwinSealVault.sol/TwinSealVault.json");
const vault = await deploy("deploy TwinSealVault", vaultArt, [await token.getAddress(), await verifier.getAddress()]);
const vaultAsOwner = vault.connect(owner);
const vaultAsAgent = vault.connect(agent);

// 3. Owner: post-quantum key (generated locally), uploaded once, then registered with proof of possession
const pq = keygen(crypto.getRandomValues(new Uint8Array(32)));
const blob = publicKeyToBlob65(pq.publicKey);
const vAsOwner = verifier.connect(owner);
const pqPointers = await vAsOwner.setKey.staticCall(blob);
await send("upload ML-DSA-65 public key (setKey)", vAsOwner.setKey(blob));
const [, nonce0] = await vault.account(owner.address);
const keyDigest = await vault.setPqKeyDigest(owner.address, ethers.keccak256(pqPointers), nonce0);
const keySig = sign(ethers.getBytes(keyDigest), pq.secretKey);
await send("setPqKey (proof of possession, 1 ML-DSA verify)", vaultAsOwner.setPqKey(pqPointers, keySig, "0x"));

// 4. Fund the vault
await send("mint", token.mint(owner.address, 20_000_000n));
await send("approve", token.connect(owner).approve(await vault.getAddress(), ethers.MaxUint256));
await send("deposit 10 tUSD8", vaultAsOwner.deposit(owner.address, 10_000_000n));

// 5. Mandate signed twice: ECDSA + ML-DSA-65 over the same EIP-712 digest
const payees = [shopA, shopB].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
const now = (await provider.getBlock("latest")).timestamp;
const [, nonce1] = await vault.account(owner.address);
const mandate = {
  owner: owner.address,
  agent: agent.address,
  payeesHash: ethers.solidityPackedKeccak256(["address[]"], [payees]),
  perPaymentCap: 2_000_000n,
  dailyCap: 5_000_000n,
  totalCap: 10_000_000n,
  approvalThreshold: 1_000_000n,
  openCap: 0n, // the list only
  openDailyCap: 0n,
  openTrust: 0,
  validUntil: BigInt(now + 7 * 86400),
  nonce: nonce1,
};
const digest = await vault.mandateDigest(mandate);
const ecdsaSig = ownerKey.signingKey.sign(digest).serialized;
const pqSig = sign(ethers.getBytes(digest), pq.secretKey);
if (!verify(pqSig, ethers.getBytes(digest), pq.publicKey)) throw new Error("off-chain ML-DSA check failed");

// a bad post-quantum signature must be refused on-chain
const badPq = new Uint8Array(pqSig);
badPq[100] ^= 1;
let refusedBadPq = "NOT REFUSED";
try {
  await vault.createMandate.staticCall(mandate, payees, ecdsaSig, badPq);
} catch (e) {
  const data = e.data ?? e.info?.error?.data ?? "";
  refusedBadPq = data === vault.interface.getError("BadPqSignature").selector ? "refused (BadPqSignature)" : "reverted: " + (e.shortMessage ?? e.message);
}
const cr = await send("createMandate (ECDSA + ML-DSA-65)", vault.connect(agent).createMandate(mandate, payees, ecdsaSig, pqSig));
const mandateId = vault.interface.parseLog(cr.logs.find((l) => l.address === vault.target && vault.interface.parseLog(l)?.name === "MandateCreated")).args.mandateId;

// 6. The agent pays, and tries what an injected prompt would ask for
const ref = ethers.id("req-1");
await send("agentPay 0.5 to shopA (paid)", vaultAsAgent.agentPay(mandateId, shopA, 500_000n, ref));
const r2 = await send("agentPay 50 to attacker (refused)", vaultAsAgent.agentPay(mandateId, attacker, 50_000_000n, ref));
await send("agentPay 1.5 to shopB (needs approval)", vaultAsAgent.agentPay(mandateId, shopB, 1_500_000n, ref));
await send("owner approves request 1", vaultAsOwner.approve(1));
await send("owner revokes mandate", vaultAsOwner.revoke(mandateId));
const r5 = await send("agentPay after revoke (refused)", vaultAsAgent.agentPay(mandateId, shopA, 100_000n, ref));

// 7. Withdraw: the owner's wallet sends it, with a real ML-DSA-65 signature over recipient, amount, nonce and deadline
const errorOf = async (call) => {
  try {
    await call();
    return "did not revert";
  } catch (e) {
    const data = e.data ?? e.info?.error?.data ?? "";
    const hit = vault.interface.fragments.find((f) => f.type === "error" && data.startsWith(vault.interface.getError(f.name).selector));
    return hit ? hit.name : "reverted: " + (e.shortMessage ?? e.message);
  }
};
async function withdrawSig(secretKey, amount) {
  const [, , wn] = await vault.account(owner.address);
  const deadline = BigInt((await provider.getBlock("latest")).timestamp + 1800);
  const d = await vault.withdrawDigest(owner.address, owner.address, amount, wn, deadline);
  return { deadline, sig: sign(ethers.getBytes(d), secretKey) };
}
const w1 = await withdrawSig(pq.secretKey, 1_000_000n);
const wrongKey = await withdrawSig(keygen(crypto.getRandomValues(new Uint8Array(32))).secretKey, 1_000_000n);
const stolenWallet = await errorOf(() => vaultAsOwner.withdraw.staticCall(owner.address, 1_000_000n, wrongKey.deadline, wrongKey.sig));
const otherSender = await errorOf(() => vault.connect(agent).withdraw.staticCall(owner.address, 1_000_000n, w1.deadline, w1.sig));
await send("withdraw 1.00 (wallet + ML-DSA-65)", vaultAsOwner.withdraw(owner.address, 1_000_000n, w1.deadline, w1.sig));
const replayWithdraw = await errorOf(() => vaultAsOwner.withdraw.staticCall(owner.address, 1_000_000n, w1.deadline, w1.sig));

// 8. Key rotation: the new key and the current key both sign; mandates signed with the old key stop working
const pq2 = keygen(crypto.getRandomValues(new Uint8Array(32)));
const pointers2 = await vAsOwner.setKey.staticCall(publicKeyToBlob65(pq2.publicKey));
await send("upload a second ML-DSA-65 key (setKey)", vAsOwner.setKey(publicKeyToBlob65(pq2.publicKey)));
const [, nonce2] = await vault.account(owner.address);
const rotDigest = ethers.getBytes(await vault.setPqKeyDigest(owner.address, ethers.keccak256(pointers2), nonce2));
const newOnly = await errorOf(() => vaultAsOwner.setPqKey.staticCall(pointers2, sign(rotDigest, pq2.secretKey), "0x"));
const oldMandate = { ...mandate, nonce: nonce2 };
const oldMandateDigest = await vault.mandateDigest(oldMandate);
const oldMandateSigs = [ownerKey.signingKey.sign(oldMandateDigest).serialized, sign(ethers.getBytes(oldMandateDigest), pq.secretKey)];
await send("setPqKey rotation (2 ML-DSA verifies)", vaultAsOwner.setPqKey(pointers2, sign(rotDigest, pq2.secretKey), sign(rotDigest, pq.secretKey)));
const staleMandate = await errorOf(() => vault.createMandate.staticCall(oldMandate, payees, ...oldMandateSigs));
const oldKeyWithdraw = await withdrawSig(pq.secretKey, 1_000_000n);
const withOldKey = await errorOf(() => vaultAsOwner.withdraw.staticCall(owner.address, 1_000_000n, oldKeyWithdraw.deadline, oldKeyWithdraw.sig));
const w2 = await withdrawSig(pq2.secretKey, 1_000_000n);
await send("withdraw 1.00 with the new key", vaultAsOwner.withdraw(owner.address, 1_000_000n, w2.deadline, w2.sig));

const checks = [
  ["withdraw with the wallet but another ML-DSA key", stolenWallet, "BadPqSignature"],
  ["withdraw with the owner's ML-DSA signature from another wallet", otherSender, "NoPqKey"],
  ["replaying a used withdraw signature", replayWithdraw, "BadPqSignature"],
  ["key change signed by the new key only", newOnly, "BadPqSignature"],
  ["mandate signed before the key change", staleMandate, "BadNonce"],
  ["withdraw signed with the replaced key", withOldKey, "BadPqSignature"],
];

// 9. Open spending and the Sentinel. A second owner (Bob, with his own real ML-DSA-65 key) lists nobody and lets
//    his agent pay unlisted payees up to 0.05 once one owner vouches for them. The first owner listed shopA and
//    shopB above, so the Sentinel already has one vouch for each.
const sentinel = new ethers.Contract(
  await vault.sentinel(),
  artifact("contracts/out/Sentinel.sol/Sentinel.json").abi,
  provider,
);
const bobKey = new ethers.Wallet(process.env.DEPLOYER_KEY ?? KEYS[0]);
const bob = deployer;
bob.address = bobKey.address;
const bobAgent = new ethers.NonceManager(new ethers.Wallet(ethers.id("e2e bob's agent"), provider));
bobAgent.address = new ethers.Wallet(ethers.id("e2e bob's agent")).address;
await send("gas for Bob's agent", bob.sendTransaction({ to: bobAgent.address, value: ethers.parseEther("1") }));
const pqBob = keygen(crypto.getRandomValues(new Uint8Array(32)));
const bobPointers = await verifier.connect(bob).setKey.staticCall(publicKeyToBlob65(pqBob.publicKey));
await send("Bob uploads his ML-DSA-65 key", verifier.connect(bob).setKey(publicKeyToBlob65(pqBob.publicKey)));
const [, bobNonce0] = await vault.account(bob.address);
const bobKeyDigest = await vault.setPqKeyDigest(bob.address, ethers.keccak256(bobPointers), bobNonce0);
await send("Bob registers it", vault.connect(bob).setPqKey(bobPointers, sign(ethers.getBytes(bobKeyDigest), pqBob.secretKey), "0x"));
await send("mint for Bob", token.mint(bob.address, 5_000_000n));
await send("Bob approves", token.connect(bob).approve(await vault.getAddress(), ethers.MaxUint256));
await send("Bob deposits 5 tUSD8", vault.connect(bob).deposit(bob.address, 5_000_000n));
const [, bobNonce1] = await vault.account(bob.address);
const openMandate = {
  owner: bob.address,
  agent: bobAgent.address,
  payeesHash: ethers.solidityPackedKeccak256(["address[]"], [[]]),
  perPaymentCap: 2_000_000n,
  dailyCap: 5_000_000n,
  totalCap: 10_000_000n,
  approvalThreshold: 1_000_000n,
  openCap: 50_000n,
  openDailyCap: 200_000n,
  openTrust: 1,
  validUntil: BigInt((await provider.getBlock("latest")).timestamp + 7 * 86400),
  nonce: bobNonce1,
};
const openDigest = await vault.mandateDigest(openMandate);
const or = await send(
  "Bob's open mandate, empty list (ECDSA + ML-DSA-65)",
  vault.createMandate(openMandate, [], bobKey.signingKey.sign(openDigest).serialized, sign(ethers.getBytes(openDigest), pqBob.secretKey)),
);
const openId = vault.interface.parseLog(or.logs.find((l) => l.address === vault.target && vault.interface.parseLog(l)?.name === "MandateCreated")).args.mandateId;
const vaultAsBobAgent = vault.connect(bobAgent);
const outcomeOf = (r) => {
  const names = r.logs.map((x) => { try { return vault.interface.parseLog(x); } catch { return null; } }).filter(Boolean);
  const refused = names.find((x) => x.name === "Refused");
  if (refused) return "refused:" + reasons[Number(refused.args.reason)];
  if (names.some((x) => x.name === "ApprovalRequested")) return "held";
  return names.some((x) => x.name === "Paid") ? "paid" : "nothing";
};
const reasons = ["None", "Revoked", "Expired", "PayeeNotAllowed", "OverPerPaymentCap", "OverDailyCap", "OverTotalCap", "InsufficientBalance", "ZeroAmount", "DuplicateRef", "TooManyHeld", "FlaggedPayee", "OverOpenCap", "OverOpenDailyCap"];
const stranger = ethers.getAddress("0x00000000000000000000000000000000000057a9");
const open = [
  ["Bob's agent pays shopA, which Bob never listed (another owner vouches)", outcomeOf(await send("open: shopA 0.05", vaultAsBobAgent.agentPay(openId, shopA, 50_000n, ethers.id("open-1")))), "paid"],
  ["... and more than the open cap", outcomeOf(await send("open: shopA 0.06", vaultAsBobAgent.agentPay(openId, shopA, 60_000n, ethers.id("open-2")))), "refused:OverOpenCap"],
  ["Bob's agent is told to pay a brand-new address", outcomeOf(await send("open: stranger 0.05", vaultAsBobAgent.agentPay(openId, stranger, 50_000n, ethers.id("open-3")))), "held"],
];
const requestId = await vault.pendingCount();
await send("Bob rejects it and flags the address", vault.connect(bob).rejectAndFlag(requestId));
open.push(["the same address again, now flagged", outcomeOf(await send("open: stranger again", vaultAsBobAgent.agentPay(openId, stranger, 50_000n, ethers.id("open-4")))), "refused:FlaggedPayee"]);
const rec = await sentinel.record(stranger);
open.push(["Sentinel record of that address (vouches/flags/attempts)", `${rec.vouches}/${rec.flags}/${rec.attempts}`, "0/1/1"]);
open.push(["Sentinel status of shopA", ["Unknown", "Trusted", "Disputed", "Flagged"][Number(await sentinel.status(shopA))], "Trusted"]);
checks.push(...open);

const refusedWhy = (r) => {
  const l = r.logs.map((x) => { try { return vault.interface.parseLog(x); } catch { return null; } }).find((x) => x?.name === "Refused");
  return l ? reasons[Number(l.args.reason)] : "none";
};

console.log("\nverifier runtime bytes:", (await provider.getCode(await verifier.getAddress())).length / 2 - 1);
console.table(gasLog.map(([step, gas, status]) => ({ step, gas, status })));
console.log("bad ML-DSA signature refused:", refusedBadPq);
console.log("attacker payment refused because:", refusedWhy(r2));
console.log("after revoke refused because:", refusedWhy(r5));
console.log("shopA balance:", (await token.balanceOf(shopA)).toString(), "shopB balance:", (await token.balanceOf(shopB)).toString(), "attacker:", (await token.balanceOf(attacker)).toString(), "stranger:", (await token.balanceOf(stranger)).toString());
console.table(checks.map(([what, got, want]) => ({ what, got, ok: got === want ? "ok" : `EXPECTED ${want}` })));
const failed = checks.filter(([, got, want]) => got !== want).length + (refusedBadPq.startsWith("refused") ? 0 : 1) + gasLog.filter(([, , st]) => st !== "ok").length;
if (failed) {
  console.error(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("all checks passed");
