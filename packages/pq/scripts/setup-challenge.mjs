// The public challenge: an agent whose private key is published on purpose.
//
// It gets its own mandate from the demo owner, sealed with the owner's wallet and ML-DSA-65 key like any other:
// it may pay DataShop only, at most 0.01 tUSD8 a payment, 0.05 a day and 0.20 in total. Anyone holding the key
// can try to make the vault pay anyone else, or more; every attempt is decided on chain and the refusals show up
// in the audit log with their reason. The key's own tQDAY (its gas) is fair game: that is the agent's wallet, not
// the vault, and it is all an attacker can take.
//
//   pnpm --filter @twinseal/pq setup-challenge          (after setup-demo)
//
// The challenge key is not a secret: it goes into deployments/<chainId>.json and the README. It is a fresh random
// key, unrelated to every other key of the project.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ethers } from "ethers";
import { sign, verify, hexToBytes } from "../src/index.js";
import { artifact, connect, txOpts, confirm, readDeployment, writeDeployment, deploymentsDir, explorerTx } from "./lib.mjs";

const { provider, chainId, local, deployerKey, wallet } = await connect();
const opts = txOpts(local);
const d = readDeployment(chainId);
if (!d.vault || !d.demo) throw new Error(`run deploy and setup-demo first (deployments/${chainId}.json)`);
const secretPath = join(deploymentsDir, `${chainId}.secret.json`);
if (!existsSync(secretPath)) throw new Error(`${secretPath} is missing: the demo owner's post-quantum key lives there`);
const secret = JSON.parse(readFileSync(secretPath, "utf8"));
const pq = secret.pq?.[d.vault];
if (!pq) throw new Error(`no post-quantum key for vault ${d.vault} in ${secretPath}`);

const ownerKey = (!local && process.env.DEMO_OWNER_PRIVATE_KEY) || deployerKey;
const owner = wallet(ownerKey);
const ownerAddr = await owner.getAddress();
if (ownerAddr.toLowerCase() !== d.demo.owner.toLowerCase()) throw new Error(`the owner key is ${ownerAddr}, but the demo owner is ${d.demo.owner}`);
const vault = new ethers.Contract(d.vault, artifact("contracts/out/TwinSealVault.sol/TwinSealVault.json").abi, owner);

d.txs = d.txs ?? {};
const send = async (label, p) => {
  const r = await confirm(await p, label);
  d.txs[label] = r.hash;
  console.log(`${label}: gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}`);
  return r;
};

// A fresh key, made once and kept with the deployment so a rerun reuses it.
const challengeKey = d.challenge?.agentPrivateKey ?? ethers.Wallet.createRandom().privateKey;
const agent = new ethers.Wallet(challengeKey).address;
const DataShop = ethers.getAddress(d.demo.shops.DataShop);
const payees = [DataShop];

const unit = 10_000n; // 0.01 tUSD8
// approvalThreshold == perPaymentCap: nothing can be held, so the key can't fill the owner's approval queue
const caps = {
  perPaymentCap: 1n * unit,
  dailyCap: 5n * unit,
  totalCap: 20n * unit,
  approvalThreshold: 1n * unit,
  openCap: 0n,
  openDailyCap: 0n,
  openTrust: 0,
};
const DAYS = Number(process.env.CHALLENGE_DAYS ?? 90);

const now = (await provider.getBlock("latest")).timestamp;
const [, nonce] = await vault.account(ownerAddr);
const m = {
  owner: ownerAddr,
  agent,
  payeesHash: ethers.solidityPackedKeccak256(["address[]"], [payees]),
  ...caps,
  validUntil: BigInt(now + DAYS * 86400),
  nonce,
};
const digest = await vault.mandateDigest(m);
const ecdsaSig = new ethers.Wallet(ownerKey).signingKey.sign(digest).serialized;
const pqSig = sign(ethers.getBytes(digest), hexToBytes(pq.secretKey));
if (!verify(pqSig, ethers.getBytes(digest), hexToBytes(pq.publicKey))) throw new Error("ML-DSA self-check failed");
const r = await send("createMandateChallenge", vault.createMandate(m, payees, ecdsaSig, pqSig, opts));
const ev = r.logs.map((l) => { try { return vault.interface.parseLog(l); } catch { return null; } }).find((x) => x?.name === "MandateCreated");

// gas for the attackers: enough for about a thousand attempts at Aevum's prices
const GAS = ethers.parseEther(local ? "1" : process.env.CHALLENGE_GAS ?? "0.05");
if ((await provider.getBalance(agent)) < GAS / 2n) await send("gasChallengeAgent", owner.sendTransaction({ to: agent, value: GAS, ...opts }));

d.challenge = {
  agent,
  agentPrivateKey: challengeKey, // published on purpose: see the README's challenge section
  mandateId: ev.args.mandateId,
  owner: ownerAddr,
  payees,
  caps: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.toString()])),
  validUntil: Number(m.validUntil),
};
writeDeployment(chainId, d);
console.log(`
challenge agent ${agent}
mandate ${d.challenge.mandateId} (valid until ${new Date(d.challenge.validUntil * 1000).toISOString()})
pays only DataShop ${DataShop}: 0.01 a payment, 0.05 a day, 0.20 in total`);
