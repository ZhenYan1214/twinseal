// Shared helpers for the deploy and demo scripts (ethers v6, legacy transactions as on Aevum).
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ethers } from "ethers";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const deploymentsDir = join(root, "deployments");

export const ANVIL_KEYS = [
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
];

export const REASONS = [
  "None",
  "Revoked",
  "Expired",
  "PayeeNotAllowed",
  "OverPerPaymentCap",
  "OverDailyCap",
  "OverTotalCap",
  "InsufficientBalance",
  "ZeroAmount",
];

export function artifact(p) {
  return JSON.parse(readFileSync(join(root, p), "utf8"));
}

export function loadEnv() {
  // minimal .env reader: KEY=VALUE lines from the repo root .env (never committed)
  const p = join(root, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

export async function connect() {
  loadEnv();
  const rpc = process.env.RPC_URL ?? "http://127.0.0.1:8545";
  const provider = new ethers.JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
  const { chainId } = await provider.getNetwork();
  const local = chainId === 31337n || chainId === 440050n;
  // Local chains always use anvil's public keys: the keys in .env are for Aevum and hold nothing here.
  const key = (name, fallback) => {
    if (local) return fallback;
    const v = process.env[name];
    if (v) return v;
    throw new Error(`${name} is not set (required on chain ${chainId})`);
  };
  const deployerKey = key("DEPLOYER_PRIVATE_KEY", ANVIL_KEYS[0]);
  if (!local && ANVIL_KEYS.includes(deployerKey)) throw new Error("refusing anvil's public key on a real network");
  const wallet = (k) => new ethers.NonceManager(new ethers.Wallet(k, provider));
  return { provider, chainId, local, deployerKey, wallet, key };
}

export function txOpts(local) {
  // Aevum: legacy (type 0) transactions, ~1 gwei
  return local ? {} : { type: 0, gasPrice: ethers.parseUnits("1.1", "gwei") };
}

export function deploymentPath(chainId) {
  return join(deploymentsDir, `${chainId}.json`);
}

export function readDeployment(chainId) {
  const p = deploymentPath(chainId);
  return existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : {};
}

export function writeDeployment(chainId, data) {
  mkdirSync(deploymentsDir, { recursive: true });
  writeFileSync(deploymentPath(chainId), JSON.stringify(data, null, 2) + "\n");
}

export function explorerTx(chainId, hash) {
  return chainId === 44005n ? `https://explorer-test.qday.info/tx/${hash}` : hash;
}
