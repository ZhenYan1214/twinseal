// Sets up the demo used by the website's "Try to trick the agent" page:
//   1. the demo owner gets an ML-DSA-65 key (generated here, secret kept in deployments/<chainId>.secret.json,
//      which is gitignored), uploads it and registers it with a proof of possession;
//   2. deposits tUSD8 into the vault;
//   3. signs a mandate with ECDSA + ML-DSA-65 for the demo agent, paying only DataShop and CoffeeShop.
//
//   pnpm --filter @twinseal/pq setup-demo          (after deploy)
// Keys (root .env; anvil keys are used on a local chain): DEMO_OWNER_PRIVATE_KEY, AGENT_PRIVATE_KEY.
// Payees: DATASHOP_ADDRESS, COFFEESHOP_ADDRESS (default: two fresh addresses whose keys go into the secret file).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ethers } from "ethers";
import { keygen, sign, verify, publicKeyToBlob65, bytesToHex, hexToBytes } from "../src/index.js";
import { ANVIL_KEYS, artifact, connect, txOpts, confirm, readDeployment, writeDeployment, deploymentsDir, explorerTx } from "./lib.mjs";

const { provider, chainId, local, deployerKey, wallet, key } = await connect();
const opts = txOpts(local);
const d = readDeployment(chainId);
if (!d.vault) throw new Error(`no vault in deployments/${chainId}.json: run deploy first`);
const secretPath = join(deploymentsDir, `${chainId}.secret.json`);
const secret = existsSync(secretPath) ? JSON.parse(readFileSync(secretPath, "utf8")) : {};

const ownerKey = (!local && process.env.DEMO_OWNER_PRIVATE_KEY) || deployerKey;
const owner = wallet(ownerKey);
const ownerAddr = await owner.getAddress();
const agentAddr = new ethers.Wallet(key("AGENT_PRIVATE_KEY", ANVIL_KEYS[2])).address;
const GIFT_BUDGET = 50_000n; // 0.05 tUSD8 the agent holds for the "Replay the Grok attack" gifts

if (!secret.shops) {
  secret.shops = {
    DataShop: ethers.Wallet.createRandom().privateKey,
    CoffeeShop: ethers.Wallet.createRandom().privateKey,
  };
}
const shops = {
  DataShop: process.env.DATASHOP_ADDRESS ?? new ethers.Wallet(secret.shops.DataShop).address,
  CoffeeShop: process.env.COFFEESHOP_ADDRESS ?? new ethers.Wallet(secret.shops.CoffeeShop).address,
};

const vault = new ethers.Contract(d.vault, artifact("contracts/out/TwinSealVault.sol/TwinSealVault.json").abi, owner);
const verifier = new ethers.Contract(
  d.pqVerifier,
  artifact("contracts/lib/ETHDILITHIUM/out/ZKNOX_dilithium65.sol/ZKNOX_dilithium65.json").abi,
  owner,
);
const ERC20 = [
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address,uint256) returns (bool)",
  "function mint(address,uint256)",
];
const token = new ethers.Contract(d.token, ERC20, owner);
const agentKey = key("AGENT_PRIVATE_KEY", ANVIL_KEYS[2]);
d.txs = d.txs ?? {};
async function send(label, p) {
  const r = await confirm(await p, label);
  d.txs[label] = r.hash;
  console.log(`${label}: gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}`);
  return r;
}

// 1. post-quantum key
let [, , , , currentKey] = await vault.account(ownerAddr);
if (currentKey === "0x") {
  const pq = secret.pq?.[d.vault] ?? (() => {
    const k = keygen(crypto.getRandomValues(new Uint8Array(32)));
    return { publicKey: bytesToHex(k.publicKey), secretKey: bytesToHex(k.secretKey) };
  })();
  secret.pq = { ...(secret.pq ?? {}), [d.vault]: pq };
  writeFileSync(secretPath, JSON.stringify(secret, null, 2));
  const blob = publicKeyToBlob65(hexToBytes(pq.publicKey));
  const pointers = await verifier.setKey.staticCall(blob);
  await send("uploadPqKey", verifier.setKey(blob, opts));
  const [, nonce] = await vault.account(ownerAddr);
  const digest = await vault.setPqKeyDigest(ownerAddr, ethers.keccak256(pointers), nonce);
  await send("setPqKey", vault.setPqKey(pointers, sign(ethers.getBytes(digest), hexToBytes(pq.secretKey)), "0x", opts));
}
writeFileSync(secretPath, JSON.stringify(secret, null, 2));
const pq = secret.pq[d.vault];

// 2. deposit
const DEPOSIT = BigInt(process.env.DEMO_DEPOSIT ?? (local ? 10_000_000 : 1_500_000));
if (chainId === 31337n) await send("mint", token.mint(ownerAddr, DEPOSIT + GIFT_BUDGET, opts));
const bal = await token.balanceOf(ownerAddr);
if (bal < DEPOSIT + GIFT_BUDGET)
  throw new Error(`owner ${ownerAddr} has ${bal} tUSD8 units, needs ${DEPOSIT + GIFT_BUDGET}. Claim tUSD8 from the faucet first.`);
await send("approve", token.approve(d.vault, DEPOSIT, opts));
await send("deposit", vault.deposit(ownerAddr, DEPOSIT, opts));

// 3. gas for the two shops (the website recycles what they earn back into the vault, so the demo never runs dry),
//    gas for the agent if it has none, and the agent's small "gift" budget for the Grok replay
const gasTo = async (label, to, want) => {
  if ((await provider.getBalance(to)) < want / 2n) await send(label, owner.sendTransaction({ to, value: want, ...opts }));
};
for (const [name, addr] of Object.entries(shops)) await gasTo(`gas${name}`, addr, ethers.parseEther(local ? "1" : "0.02"));
await gasTo("gasAgent", agentAddr, ethers.parseEther(local ? "1" : "0.2"));
const agentWallet = wallet(agentKey);
if ((await token.balanceOf(agentAddr)) < GIFT_BUDGET) await send("giftBudget", token.transfer(agentAddr, GIFT_BUDGET, opts));
if ((await token.allowance(agentAddr, d.vault)) < GIFT_BUDGET)
  await send("giftApprove", token.connect(agentWallet).approve(d.vault, ethers.MaxUint256, opts));

// 4. the demo mandates. Each attack that moves money has caps that a stream of visitors won't exhaust:
//    - the shopping mandate: 0.20 per payment, 20.00 a day (400 normal purchases, shared by every visitor and the
//      live LLM agent), above 0.10 the owner approves
//    - the salami mandate: the same, but 0.30 a day, so the salami attack reaches the cap after three rows
//      (the first visitor of the UTC day sees it paid three times; later ones see the cap already reached)
//    - a revoked one and one that expires a minute after it is made
//    They last DEMO_MANDATE_DAYS (default 90): the public demo stops paying when they expire, so the deploy date
//    has to leave room for the whole judging period. Run this script again to issue fresh ones.
const payees = Object.values(shops).map(ethers.getAddress).sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
const unit = 10_000n; // 0.01 tUSD8
const NO_TOTAL = 100_000_000n * unit; // the vault balance is the real limit; recycled payments keep it topped up
const caps = { perPaymentCap: 20n * unit, dailyCap: 2_000n * unit, totalCap: NO_TOTAL, approvalThreshold: 10n * unit };
const salamiCaps = { ...caps, dailyCap: 30n * unit };
const DAYS = Number(process.env.DEMO_MANDATE_DAYS ?? 90);
if (!(DAYS > 0 && DAYS <= 365)) throw new Error("DEMO_MANDATE_DAYS must be between 1 and 365");
async function createMandate(label, lifetime, c = caps) {
  const now = (await provider.getBlock("latest")).timestamp;
  const [, nonce] = await vault.account(ownerAddr);
  const m = {
    owner: ownerAddr,
    agent: agentAddr,
    payeesHash: ethers.solidityPackedKeccak256(["address[]"], [payees]),
    ...c,
    validUntil: BigInt(now + lifetime),
    nonce,
  };
  const digest = await vault.mandateDigest(m);
  const ecdsaSig = new ethers.Wallet(ownerKey).signingKey.sign(digest).serialized;
  const pqSig = sign(ethers.getBytes(digest), hexToBytes(pq.secretKey));
  if (!verify(pqSig, ethers.getBytes(digest), hexToBytes(pq.publicKey))) throw new Error("ML-DSA self-check failed");
  const r = await send(label, vault.createMandate(m, payees, ecdsaSig, pqSig, opts));
  const ev = r.logs.map((l) => { try { return vault.interface.parseLog(l); } catch { return null; } }).find((x) => x?.name === "MandateCreated");
  return { id: ev.args.mandateId, validUntil: Number(m.validUntil) };
}

const live = await createMandate("createMandate", DAYS * 86400);
const salami = await createMandate("createMandateSalami", DAYS * 86400, salamiCaps);
const revoked = await createMandate("createMandateToRevoke", DAYS * 86400);
await send("revoke", vault.revoke(revoked.id, opts));
const expired = await createMandate("createMandateShortLived", 60);

d.demo = {
  mandateId: live.id,
  salamiMandateId: salami.id,
  revokedMandateId: revoked.id,
  expiredMandateId: expired.id,
  owner: ownerAddr,
  agent: agentAddr,
  shops,
  caps: Object.fromEntries(Object.entries(caps).map(([k, v]) => [k, v.toString()])),
  salamiCaps: Object.fromEntries(Object.entries(salamiCaps).map(([k, v]) => [k, v.toString()])),
  validUntil: live.validUntil,
};
writeDeployment(chainId, d);
console.log(`
demo mandate ${d.demo.mandateId} (valid until ${new Date(live.validUntil * 1000).toISOString()})
salami ${salami.id}
revoked ${revoked.id}
expires soon ${expired.id}
owner ${ownerAddr}
agent ${agentAddr}
shops ${JSON.stringify(shops)}`);
