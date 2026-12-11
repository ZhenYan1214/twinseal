// Registers TwinSeal's agents in QDay's ERC-8004 Identity Registry on Aevum testnet (chain 44005).
//
//   pnpm --filter @twinseal/pq register-8004
//
// Two identities, both sent from AGENT_PRIVATE_KEY (the demo agent, the address that calls vault.agentPay), so the
// registry's reserved agentWallet metadata, which it sets to the caller, is the address that really pays:
//   demoAgent  the demo paying agent. agentURI is a data: URI holding its ERC-8004 registration-v1 file, so it
//              resolves at once; after minting, the URI is rewritten once to add its own agentId to `registrations`.
//   service    TwinSeal itself (vault, Sentinel, A2A card, MCP server, DataShop over HTTP 402). agentURI is
//              https://twinseal.vercel.app/.well-known/agent-registration.json, which this script writes to
//              web/public/.well-known/ (live after the next deploy of the website).
// Extra metadata on both: vault, sentinel and, for the agent, its mandate id (raw bytes, as the registry stores them).
//
// Idempotent: agentIds are kept in deployments/<chainId>-erc8004.json; a rerun only rewrites a URI that changed.
// The registry is QDay's: an EIP-1967 proxy deployed by the same QDay wallet that deployed tUSD8, implementation
// IdentityRegistryUpgradeable 2.0.0 (erc-8004-contracts). REGISTRY=0x… overrides it.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ethers } from "ethers";
import { ANVIL_KEYS, connect, txOpts, confirm, readDeployment, deploymentsDir, root, explorerTx } from "./lib.mjs";

const QDAY_IDENTITY_REGISTRY = "0xF45E7f39Caba1d2055f613970575a7e7069636Be";
const SITE = "https://twinseal.vercel.app";
const REPO = "https://github.com/ZhenYan1214/twinseal";
const REG_TYPE = "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";

const ABI = [
  "function register(string agentURI, (string metadataKey, bytes metadataValue)[] metadata) returns (uint256 agentId)",
  "function setAgentURI(uint256 agentId, string newURI)",
  "function tokenURI(uint256 agentId) view returns (string)",
  "function ownerOf(uint256 agentId) view returns (address)",
  "function balanceOf(address owner) view returns (uint256)",
  "function getMetadata(uint256 agentId, string metadataKey) view returns (bytes)",
  "function getAgentWallet(uint256 agentId) view returns (address)",
  "function getVersion() view returns (string)",
  "function name() view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
  "event URIUpdated(uint256 indexed agentId, string newURI, address indexed updatedBy)",
  "event MetadataSet(uint256 indexed agentId, string indexed indexedMetadataKey, string metadataKey, bytes metadataValue)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)",
];

const { provider, chainId, local, key, wallet } = await connect();
const registryAddr = ethers.getAddress(process.env.REGISTRY ?? (chainId === 44005n ? QDAY_IDENTITY_REGISTRY : ""));
if (!registryAddr) throw new Error(`no ERC-8004 registry known on chain ${chainId}: set REGISTRY=0x…`);
const opts = txOpts(local);
const d = readDeployment(chainId);
if (!d.vault || !d.demo?.agent) throw new Error(`deployments/${chainId}.json has no vault or demo agent`);

const agentKey = key("AGENT_PRIVATE_KEY", ANVIL_KEYS[1]);
const signer = wallet(agentKey);
const me = await signer.getAddress();
if (me.toLowerCase() !== d.demo.agent.toLowerCase()) throw new Error(`AGENT_PRIVATE_KEY is ${me}, not the demo agent ${d.demo.agent}`);

const registry = new ethers.Contract(registryAddr, ABI, signer);
if ((await provider.getCode(registryAddr)) === "0x") throw new Error(`no contract at ${registryAddr}`);
const version = await registry.getVersion();
console.log(`registry ${registryAddr} (${await registry.name()} v${version}) on chain ${chainId}; sender ${me}`);
console.log(`sender balance ${ethers.formatEther(await provider.getBalance(me))} tQDAY`);

const statePath = join(deploymentsDir, `${chainId}-erc8004.json`);
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
state.chainId = Number(chainId);
state.identityRegistry = registryAddr;
state.agentRegistry = `eip155:${chainId}:${registryAddr}`;
state.registryVersion = version;
state.agents = state.agents ?? {};
const save = () => {
  mkdirSync(deploymentsDir, { recursive: true });
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
};

const caip = (a) => `eip155:${chainId}:${ethers.getAddress(a)}`;
const regs = (id) => (id === undefined ? [] : [{ agentId: Number(id), agentRegistry: state.agentRegistry }]);

// ---- registration files ----------------------------------------------------------------------------------------
function demoAgentFile(id) {
  return {
    type: REG_TYPE,
    name: "TwinSeal demo agent",
    description:
      "Pays for data on QDay Aevum only through a TwinSeal mandate: its key can ask the vault (agentPay) to pay a listed payee within the owner's caps, and nothing else. The vault answers paid, held for the owner, or refused with a reason.",
    image: `${SITE}/icon.svg`,
    services: [
      { name: "web", endpoint: SITE },
      { name: "A2A", endpoint: `${SITE}/.well-known/agent-card.json`, version: "0.3.0" },
      { name: "agentWallet", endpoint: caip(me) },
      { name: "vault", endpoint: caip(d.vault) },
    ],
    x402Support: true,
    active: true,
    registrations: regs(id),
    supportedTrust: ["reputation"],
  };
}

function serviceFile(serviceId, demoId) {
  return {
    type: REG_TYPE,
    name: "TwinSeal",
    description:
      "Spending mandates for AI agents on QDay Aevum testnet (chain 44005). An owner seals a mandate with ECDSA and ML-DSA-65 (post-quantum, verified in Solidity): payees, caps per payment, per day and in total, an approval line and an expiry. The agent's key can only ask; the vault answers paid, held for the owner, or refused with a reason. A shared Sentinel makes one owner's flag protect every owner's agent.",
    image: `${SITE}/icon.svg`,
    services: [
      { name: "web", endpoint: SITE },
      { name: "A2A", endpoint: `${SITE}/.well-known/agent-card.json`, version: "0.3.0" },
      {
        name: "MCP",
        endpoint: `${REPO}/tree/main/packages/mcp`,
        version: "stdio",
        mcpTools: ["check_payee", "preview_payment", "pay"],
      },
      { name: "x402", endpoint: `${SITE}/api/datashop` },
      { name: "docs", endpoint: `${SITE}/llms.txt` },
      { name: "agentWallet", endpoint: caip(me) },
      { name: "vault", endpoint: caip(d.vault) },
      { name: "sentinel", endpoint: caip(d.sentinel) },
    ],
    x402Support: true,
    active: true,
    registrations: regs(serviceId),
    supportedTrust: ["reputation"],
    "x-twinseal": {
      chainId: Number(chainId),
      vault: d.vault,
      sentinel: d.sentinel,
      pqVerifier: d.pqVerifier,
      token: d.token,
      demoAgent: demoId === undefined ? null : { agentId: Number(demoId), agentRegistry: state.agentRegistry, address: me },
    },
  };
}

const dataURI = (obj) => `data:application/json;base64,${Buffer.from(JSON.stringify(obj)).toString("base64")}`;
const SERVICE_URI = `${SITE}/.well-known/agent-registration.json`;
const md = (k, v) => ({ metadataKey: k, metadataValue: v });

const entries = [
  {
    label: "demoAgent",
    uri: (id) => dataURI(demoAgentFile(id)),
    metadata: [
      md("vault", ethers.getBytes(d.vault)),
      md("sentinel", ethers.getBytes(d.sentinel)),
      md("mandateId", ethers.getBytes(d.demo.mandateId)),
    ],
  },
  {
    label: "service",
    uri: () => SERVICE_URI,
    metadata: [md("vault", ethers.getBytes(d.vault)), md("sentinel", ethers.getBytes(d.sentinel))],
  },
];

// ---- guard: never mint a second identity because the state file went missing -------------------------------------
const held = await registry.balanceOf(me);
const known = Object.values(state.agents).filter((a) => a.owner?.toLowerCase() === me.toLowerCase()).length;
if (held > BigInt(known) && process.env.FORCE !== "1")
  throw new Error(`${me} already holds ${held} identities in this registry but ${statePath} records ${known}. Add them to the file, or FORCE=1.`);

const record = (label, extra = {}) => {
  const a = (state.agents[label] = state.agents[label] ?? {});
  a.txs = a.txs ?? {};
  Object.assign(a, extra);
  return a;
};

for (const e of entries) {
  const rec = state.agents[e.label];
  if (rec?.agentId !== undefined) {
    const owner = await registry.ownerOf(rec.agentId);
    if (owner.toLowerCase() !== me.toLowerCase()) throw new Error(`${e.label}: agent ${rec.agentId} is owned by ${owner}, not ${me}`);
    console.log(`${e.label}: already registered as agent ${rec.agentId}`);
    continue;
  }
  const uri = e.uri(undefined);
  console.log(`${e.label}: registering (${uri.length} chars of agentURI, ${e.metadata.length} metadata entries)…`);
  const tx = await registry.register(uri, e.metadata, opts);
  console.log(`  sent ${tx.hash}`);
  const r = await confirm(tx, `${e.label}.register`);
  const ev = r.logs.map((l) => { try { return registry.interface.parseLog(l); } catch { return null; } }).filter(Boolean);
  const reg = ev.find((x) => x.name === "Registered");
  if (!reg) throw new Error(`${e.label}: no Registered event in ${r.hash}`);
  const agentId = reg.args.agentId;
  const a = record(e.label, { agentId: Number(agentId), owner: me, agentWallet: me, agentURI: uri });
  a.txs.register = { hash: r.hash, block: r.blockNumber, gasUsed: r.gasUsed.toString(), explorer: explorerTx(chainId, r.hash) };
  a.events = ev.map((x) => x.name);
  save();
  console.log(`  agent ${agentId}: gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}  events ${a.events.join(", ")}`);
}

// ---- URIs that carry the agentId: rewrite on chain only if they changed --------------------------------------------
const demoId = state.agents.demoAgent.agentId;
const serviceId = state.agents.service.agentId;
for (const e of entries) {
  const a = state.agents[e.label];
  const want = e.uri(a.agentId);
  const have = await registry.tokenURI(a.agentId);
  if (have === want) { a.agentURI = want; continue; }
  console.log(`${e.label}: setting agentURI with its agentId…`);
  const r = await confirm(await registry.setAgentURI(a.agentId, want, opts), `${e.label}.setAgentURI`);
  a.agentURI = want;
  a.txs.setAgentURI = { hash: r.hash, block: r.blockNumber, gasUsed: r.gasUsed.toString(), explorer: explorerTx(chainId, r.hash) };
  save();
  console.log(`  gas ${r.gasUsed}  ${explorerTx(chainId, r.hash)}`);
}

// ---- the service's registration file on the website --------------------------------------------------------------
const webFile = join(root, "web/public/.well-known/agent-registration.json");
writeFileSync(webFile, JSON.stringify(serviceFile(serviceId, demoId), null, 2) + "\n");
console.log(`wrote ${webFile} (serve it at ${SERVICE_URI})`);

// ---- read back ---------------------------------------------------------------------------------------------------
for (const [label, a] of Object.entries(state.agents)) {
  const uri = await registry.tokenURI(a.agentId);
  const owner = await registry.ownerOf(a.agentId);
  const aw = await registry.getAgentWallet(a.agentId);
  const vault = await registry.getMetadata(a.agentId, "vault");
  const ok = uri === a.agentURI && owner.toLowerCase() === me.toLowerCase() && ethers.hexlify(vault).toLowerCase() === d.vault.toLowerCase();
  a.verified = { tokenURIMatches: uri === a.agentURI, owner, agentWallet: aw, vaultMetadata: ethers.getAddress(ethers.hexlify(vault)) };
  a.token = `https://explorer-test.qday.info/token/${registryAddr}/instance/${a.agentId}`;
  console.log(`${label}: agent ${a.agentId} owner ${owner} agentWallet ${aw} vault ${a.verified.vaultMetadata} ${ok ? "OK" : "MISMATCH"}`);
  if (uri.startsWith("data:")) console.log(`  ${JSON.stringify(JSON.parse(Buffer.from(uri.split(",")[1], "base64").toString()).registrations)}`);
  else console.log(`  tokenURI ${uri}`);
  if (!ok) process.exitCode = 1;
}
state.updatedAt = new Date().toISOString();
save();
console.log(`saved ${statePath}`);
