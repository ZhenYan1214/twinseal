// Server only: imported by API routes, never by a page. It reads AGENT_PRIVATE_KEY.
import { rpc } from "@/lib/rpc.server";
import {
  BaseError,
  concat,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  erc20Abi,
  maxUint256,
  isHex,
  keccak256,
  parseEventLogs,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { nonceManager, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { aevumFork, isAnvilAccount, localAnvil } from "@aevum-kit/aevum";
import type { Network } from "./env";
import { twinSealVaultAbi } from "./twinsealAbi";
import { REASONS, type ReasonName, type TwinSealDeployment } from "./twinseal";
import { envNumber } from "./envNumber";
import { vaultLog } from "./vaultLog.server";

/**
 * The demo agent: a server-side key that the demo mandate names as its agent.
 * The whole point of TwinSeal is that this key is assumed stolen. It can only do what the mandate allows,
 * so the website lets anyone drive it.
 */
const LOCAL_CHAINS = new Set<number>([localAnvil.id, aevumFork.id]);
// anvil's third public key, the agent setup-demo uses on local chains
const ANVIL_AGENT_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a";

// Local chains always use anvil's agent key (setup-demo does the same); AGENT_PRIVATE_KEY is for Aevum.
let configured: PrivateKeyAccount | null | undefined;
let local: PrivateKeyAccount | undefined;
export function agentAccount(net: Network): PrivateKeyAccount | undefined {
  if (LOCAL_CHAINS.has(net.chain.id)) return (local ??= privateKeyToAccount(ANVIL_AGENT_KEY, { nonceManager }));
  if (configured === undefined) {
    const raw = process.env.AGENT_PRIVATE_KEY?.trim();
    const key = (raw ? (raw.startsWith("0x") ? raw : `0x${raw}`) : "") as Hex;
    configured = key && isHex(key) && key.length === 66 ? privateKeyToAccount(key, { nonceManager }) : null;
  }
  return configured && !isAnvilAccount(configured.address) ? configured : undefined;
}

/**
 * The shared-defense scene's other keys: Alice and Bob (owners) and their agents. They are derived from the demo
 * agent's key, the way packages/pq/scripts/lib.mjs `demoKey` does, so the server needs no other secret. They hold
 * test money only, and the scene lets any visitor drive them.
 */
export type SideRole = "alice" | "alice-agent" | "bob" | "bob-agent";
const side = new Map<string, PrivateKeyAccount>();
export function sideAccount(net: Network, role: SideRole): PrivateKeyAccount | undefined {
  const base = LOCAL_CHAINS.has(net.chain.id) ? (ANVIL_AGENT_KEY as Hex) : agentAccount(net) ? normalKey(process.env.AGENT_PRIVATE_KEY) : undefined;
  if (!base) return undefined;
  const slot = `${LOCAL_CHAINS.has(net.chain.id) ? "local" : "live"}:${role}`;
  let a = side.get(slot);
  if (!a) side.set(slot, (a = privateKeyToAccount(keccak256(concat([base, toHex(`twinseal-demo:${role}`)])), { nonceManager })));
  return a;
}
const normalKey = (raw: string | undefined) => {
  const t = raw?.trim() ?? "";
  return (t.startsWith("0x") ? t : `0x${t}`) as Hex;
};

export const ref = (label: string) => keccak256(toHex(`twinseal:${label}:${Date.now()}:${Math.random()}`));
/** The ref for an invoice or order id. The vault pays each ref once per owner and payee, across all of the
 *  owner's mandates, so the same bill can't be paid twice. */
export { invoiceRef } from "./datashop.server";

export interface Outcome {
  /** paid · pending (waits for the owner) · refused (Refused event) · reverted (the call itself failed) · done (any other transaction) */
  outcome: "paid" | "pending" | "refused" | "reverted" | "done";
  reason?: ReasonName;
  /** For reverts: the custom error name, e.g. NotOwner. */
  error?: string;
  hash?: Hex;
  gasUsed?: string;
  requestId?: string;
  amount?: string;
  payee?: Address;
}

/** How often a receipt is looked for. viem's default is 4 s; Aevum makes a block about every 1.5 s. */
const POLL_MS = 1_000;

export function clients(net: Network, account: PrivateKeyAccount) {
  const transport = rpc();
  return {
    pub: createPublicClient({ chain: net.chain, transport, pollingInterval: POLL_MS }),
    wallet: createWalletClient({ account, chain: net.chain, transport }),
  };
}

/**
 * Sends a contract call from a server-held key. Two serverless instances can share one key and pick the same
 * nonce; when the node says so, the nonce is read again from the chain and the call is sent once more.
 */
export async function sendAs(
  net: Network,
  account: PrivateKeyAccount,
  call: Parameters<ReturnType<typeof clients>["wallet"]["writeContract"]>[0],
): Promise<Hex> {
  const { wallet } = clients(net, account);
  for (let attempt = 0; ; attempt++) {
    try {
      return await wallet.writeContract({ ...call, type: "legacy" } as typeof call);
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      // not "already known": that transaction went through, and sending again would pay twice
      if (attempt >= 2 || !/nonce too low|replacement transaction|underpriced/i.test(text)) throw e;
      nonceManager.reset({ address: account.address, chainId: net.chain.id });
    }
  }
}

/** The custom error name of a reverted call, if there is one. */
export function revertName(e: unknown): string {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.reason ?? "reverted";
    return e.shortMessage;
  }
  return String(e);
}

/** Sends agentPay for real and reads what the vault did from the receipt's events. */
export async function agentPay(
  net: Network,
  vault: Address,
  account: PrivateKeyAccount,
  mandateId: Hex,
  payee: Address,
  amount: bigint,
  refLabel: string,
  /** Pay against this exact ref (an invoice) instead of a fresh one per call. */
  fixedRef?: Hex,
): Promise<Outcome> {
  const { pub } = clients(net, account);
  const payRef = fixedRef ?? ref(refLabel);
  const call = {
    account,
    address: vault,
    abi: twinSealVaultAbi,
    functionName: "agentPay",
    args: [mandateId, payee, amount, payRef],
  } as const;
  try {
    await pub.simulateContract(call);
  } catch (e) {
    return { outcome: "reverted", error: revertName(e), payee, amount: amount.toString() };
  }
  const hash = await sendAs(net, account, call);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  // another server instance can send with the same nonce and replace this one: never report its result as ours
  if (receipt.transactionHash.toLowerCase() !== hash.toLowerCase())
    return { outcome: "reverted", error: "replaced by another transaction; try again", hash, payee, amount: amount.toString() };
  const logs = parseEventLogs({ abi: twinSealVaultAbi, logs: receipt.logs }).filter(
    (l) => l.address.toLowerCase() === vault.toLowerCase() && (!("ref" in l.args) || l.args.ref === payRef),
  );
  const base = { hash, gasUsed: receipt.gasUsed.toString(), payee, amount: amount.toString() };
  for (const l of logs) {
    if (l.eventName === "Paid") return { ...base, outcome: "paid" };
    if (l.eventName === "Refused") return { ...base, outcome: "refused", reason: REASONS[Number(l.args.reason)] };
    if (l.eventName === "ApprovalRequested") return { ...base, outcome: "pending", requestId: l.args.requestId.toString() };
  }
  return { ...base, outcome: "reverted", error: receipt.status === "reverted" ? "reverted on chain" : "no vault event" };
}

/**
 * Demo upkeep: the agent withdraws a payment of its own that waits for the owner. Nobody answers the public demo's
 * held requests (the server has no owner key), so without this, MAX_HELD of them would fill the demo mandate's queue
 * and every later payment above the threshold would be refused as TooManyHeld.
 */
export async function cancelHeld(net: Network, vault: Address, account: PrivateKeyAccount, requestId: bigint): Promise<Outcome> {
  const { pub } = clients(net, account);
  const call = { account, address: vault, abi: twinSealVaultAbi, functionName: "cancel", args: [requestId] } as const;
  try {
    await pub.simulateContract(call);
  } catch (e) {
    return { outcome: "reverted", error: revertName(e), requestId: requestId.toString() };
  }
  const hash = await sendAs(net, account, call);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") return { outcome: "reverted", error: "reverted on chain", hash, requestId: requestId.toString() };
  return { outcome: "done", hash, gasUsed: receipt.gasUsed.toString(), requestId: requestId.toString() };
}

/**
 * Demo upkeep, at the start of a run: withdraws demo requests that an earlier run held but never got to withdraw
 * (it timed out, or its withdrawal failed). Without this, leftovers would pile up to MAX_HELD and every later
 * payment above the threshold would be refused as TooManyHeld for good. Only acts once half the queue is used,
 * so a run that is between its hold and its withdrawal is left alone.
 */
export async function clearStaleHeld(net: Network, d: TwinSealDeployment, agent: PrivateKeyAccount): Promise<number> {
  const pub = createPublicClient({ chain: net.chain, transport: rpc(), pollingInterval: POLL_MS });
  const m = await pub.readContract({ address: d.vault, abi: twinSealVaultAbi, functionName: "mandate", args: [d.demo.mandateId] });
  if (m.held < 4) return 0;
  const { logs } = await vaultLog(net, d.vault, d.deployBlock);
  const raw = logs.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) })) as unknown as Parameters<typeof parseEventLogs>[0]["logs"];
  const open = new Set<bigint>();
  for (const l of parseEventLogs({ abi: twinSealVaultAbi, logs: raw })) {
    if (l.eventName === "ApprovalRequested" && l.args.mandateId === d.demo.mandateId) open.add(l.args.requestId);
    if (l.eventName === "ApprovalResolved") open.delete(l.args.requestId);
  }
  let n = 0;
  for (const id of open) if ((await cancelHeld(net, d.vault, agent, id)).outcome === "done") n++;
  return n;
}

/**
 * Keeps the public demo from running dry. The two demo shops are throwaway addresses whose keys only this
 * server holds (TWINSEAL_SHOP_KEYS_<NETWORK>). When the owner's vault balance falls below `low`, each shop
 * deposits what it earned back into the owner's vault balance. Two ordinary transactions per shop: approve, deposit.
 * Returns the transactions sent, so the caller can show them.
 */
let recycling: Promise<Hex[]> | null = null;
export function recycle(
  net: Network,
  vault: Address,
  token: Address,
  owner: Address,
  low = BigInt(Math.floor(envNumber("TWINSEAL_RECYCLE_BELOW", 1_000_000))), // 1.00 tUSD8
  /** The most one shop deposits in one go: the scene's owners need little, and the rest stays for the main demo. */
  most?: bigint,
): Promise<Hex[]> {
  // one at a time: two overlapping runs would send from the same shop with the same nonce
  recycling ??= recycleNow(net, vault, token, owner, low, most).finally(() => (recycling = null));
  return recycling;
}

async function recycleNow(net: Network, vault: Address, token: Address, owner: Address, low: bigint, most?: bigint): Promise<Hex[]> {
  let keys: Record<string, string>;
  try {
    keys = JSON.parse(process.env[`TWINSEAL_SHOP_KEYS_${net.key.toUpperCase()}`] ?? "{}");
  } catch {
    return [];
  }
  const pub = createPublicClient({ chain: net.chain, transport: rpc(), pollingInterval: POLL_MS });
  const [balance] = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "account", args: [owner] });
  if (balance >= low) return [];
  const sent: Hex[] = [];
  for (const raw of Object.values(keys)) {
    const shop = privateKeyToAccount(raw as Hex);
    const wallet = createWalletClient({ account: shop, chain: net.chain, transport: rpc() });
    const has = await pub.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [shop.address] });
    const earned = most !== undefined && has > most ? most : has;
    if (earned === 0n) continue;
    try {
      const allowance = await pub.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [shop.address, vault] });
      if (allowance < earned) {
        const h = await wallet.writeContract({ address: token, abi: erc20Abi, functionName: "approve", args: [vault, maxUint256], type: "legacy" });
        await pub.waitForTransactionReceipt({ hash: h });
        sent.push(h);
      }
      const h = await wallet.writeContract({
        address: vault,
        abi: twinSealVaultAbi,
        functionName: "deposit",
        args: [owner, earned],
        type: "legacy",
      });
      await pub.waitForTransactionReceipt({ hash: h });
      sent.push(h);
    } catch (e) {
      console.error("[recycle]", shop.address, revertName(e));
    }
  }
  return sent;
}

/**
 * Whether the public demo can still run. Every try is a real transaction, refusals included, so the agent pays gas
 * on each one; the shops pay gas when they recycle their earnings; the agent's tUSD8 pays the Grok "gift".
 * Nothing refills these on its own: this is what the maintainer checks (GET /api/agent), and what the page
 * shows when a wallet runs low, instead of a bare transaction error.
 */
export interface DemoHealth {
  /** Every wallet can pay for its next transactions and the demo mandate is still valid. */
  ok: boolean;
  /** What is wrong, in plain words. */
  problems: string[];
  agent: { address: Address; gas: string; runsLeft: number };
  shops: { name: string; address: Address; gas: string; low: boolean }[];
  /** How many more Grok replays can send their 0.001 gift. */
  giftsLeft: number;
  /** Unix seconds: after this the demo mandate pays nothing. */
  mandateValidUntil: number;
}

/** Gas one try can use: a live LLM run makes up to three payments and withdraws what it left held. */
const RUN_GAS = 400_000n;
/** A shop's recycle: approve (once) and deposit. */
const RECYCLE_GAS = 150_000n;
const LOW_RUNS = 20;
const HEALTH_MS = 30_000;
const health = new Map<number, { at: number; value: Promise<DemoHealth> }>();

export function demoHealth(net: Network, d: TwinSealDeployment, agent: PrivateKeyAccount): Promise<DemoHealth> {
  const hit = health.get(net.chain.id);
  if (hit && Date.now() - hit.at < HEALTH_MS) return hit.value;
  const value = readHealth(net, d, agent);
  health.set(net.chain.id, { at: Date.now(), value });
  value.catch(() => health.delete(net.chain.id));
  return value;
}

async function readHealth(net: Network, d: TwinSealDeployment, agent: PrivateKeyAccount): Promise<DemoHealth> {
  const pub = createPublicClient({ chain: net.chain, transport: rpc(), pollingInterval: POLL_MS });
  const shops = Object.entries(d.demo.shops);
  const [gasPrice, agentGas, gifts, block, ...shopGas] = await Promise.all([
    pub.getGasPrice(),
    pub.getBalance({ address: agent.address }),
    pub.readContract({ address: d.token, abi: erc20Abi, functionName: "balanceOf", args: [agent.address] }),
    pub.getBlock(),
    ...shops.map(([, address]) => pub.getBalance({ address })),
  ]);
  const perRun = gasPrice * RUN_GAS;
  const runsLeft = perRun === 0n ? Number.MAX_SAFE_INTEGER : Number(agentGas / perRun);
  const problems: string[] = [];
  const wrongKey = agent.address.toLowerCase() !== d.demo.agent.toLowerCase();
  if (wrongKey) problems.push(`AGENT_PRIVATE_KEY is ${agent.address}, but the demo mandate's agent is ${d.demo.agent}.`);
  if (runsLeft < 1) problems.push("The demo agent is out of gas: tries can't be sent until it is topped up.");
  else if (runsLeft < LOW_RUNS) problems.push(`The demo agent has gas for about ${runsLeft} more tries.`);
  const shopRows = shops.map(([name, address], i) => {
    const low = shopGas[i] < gasPrice * RECYCLE_GAS * 2n;
    if (low) problems.push(`${name} is low on gas, so it can't put its earnings back into the vault.`);
    return { name, address, gas: shopGas[i].toString(), low };
  });
  const giftsLeft = Number(gifts / 1_000n); // 0.001 tUSD8 each
  if (giftsLeft < 1) problems.push("The agent's gift budget is spent: the Grok replay runs without its gift.");
  if (block.timestamp > BigInt(d.demo.validUntil)) problems.push("The demo mandate has expired: run setup-demo again to issue a new one.");
  // the gift budget only trims one step of one attack, so it is reported but doesn't make the demo unhealthy
  const ok = !wrongKey && runsLeft >= LOW_RUNS && !shopRows.some((s) => s.low) && block.timestamp <= BigInt(d.demo.validUntil);
  if (!ok) console.warn("[demo health]", problems.join(" "));
  return {
    ok,
    problems,
    agent: { address: agent.address, gas: agentGas.toString(), runsLeft: Math.min(runsLeft, 1_000_000) },
    shops: shopRows,
    giftsLeft,
    mandateValidUntil: d.demo.validUntil,
  };
}

/** A refusal for a try the agent can't pay gas for, or undefined when it can. Fails open if the node can't be read. */
export async function outOfGas(net: Network, d: TwinSealDeployment, agent: PrivateKeyAccount): Promise<string | undefined> {
  // a wrong key would make every try revert with NotAgent, which looks like the vault blocking a normal purchase
  if (agent.address.toLowerCase() !== d.demo.agent.toLowerCase())
    return "The server's agent key isn't the demo mandate's agent (check AGENT_PRIVATE_KEY). Its maintainer has to fix it.";
  const h = await demoHealth(net, d, agent).catch(() => undefined);
  return h && h.agent.runsLeft < 1 ? "The demo agent is out of gas (tQDAY for transaction fees). Its maintainer has to top it up; try again later." : undefined;
}

/** Sends a vault call from a server-held key and waits for it. For the scene's owner decisions (approve, rejectAndFlag). */
export async function vaultSend(
  net: Network,
  vault: Address,
  account: PrivateKeyAccount,
  functionName: "approve" | "rejectAndFlag" | "reject" | "cancel",
  requestId: bigint,
): Promise<Outcome & { logs?: ReturnType<typeof parseEventLogs<typeof twinSealVaultAbi>> }> {
  const { pub } = clients(net, account);
  const call = { account, address: vault, abi: twinSealVaultAbi, functionName, args: [requestId] } as const;
  try {
    await pub.simulateContract(call);
  } catch (e) {
    return { outcome: "reverted", error: revertName(e), requestId: requestId.toString() };
  }
  const hash = await sendAs(net, account, call);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || receipt.transactionHash.toLowerCase() !== hash.toLowerCase())
    return { outcome: "reverted", error: "reverted on chain", hash, requestId: requestId.toString() };
  const logs = parseEventLogs({ abi: twinSealVaultAbi, logs: receipt.logs }).filter((l) => l.address.toLowerCase() === vault.toLowerCase());
  return { outcome: "done", hash, gasUsed: receipt.gasUsed.toString(), requestId: requestId.toString(), logs };
}

/** The owner flags a payee their vault already paid (`flagPayee`): a payment that turned out to be a scam. */
export async function flagPaid(
  net: Network,
  vault: Address,
  account: PrivateKeyAccount,
  payee: Address,
): Promise<Outcome & { logs?: ReturnType<typeof parseEventLogs<typeof twinSealVaultAbi>> }> {
  const { pub } = clients(net, account);
  const call = { account, address: vault, abi: twinSealVaultAbi, functionName: "flagPayee", args: [payee] } as const;
  try {
    await pub.simulateContract(call);
  } catch (e) {
    return { outcome: "reverted", error: revertName(e) };
  }
  const hash = await sendAs(net, account, call);
  const receipt = await pub.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || receipt.transactionHash.toLowerCase() !== hash.toLowerCase())
    return { outcome: "reverted", error: "reverted on chain", hash };
  return { outcome: "done", hash, gasUsed: receipt.gasUsed.toString() };
}

/**
 * Scene upkeep: a visitor who leaves before deciding leaves a request waiting on Alice's mandate. The vault keeps at
 * most MAX_HELD per mandate, so the agents withdraw their own requests once they are a few minutes old, or sooner
 * when a queue is nearly full. Looks at the newest requests only.
 */
export async function clearSideHeld(
  net: Network,
  vault: Address,
  owners: { mandateId: Hex; agent: PrivateKeyAccount }[],
  olderThanSeconds = 240,
  look = 24n,
): Promise<number> {
  const pub = createPublicClient({ chain: net.chain, transport: rpc(), pollingInterval: POLL_MS });
  const [count, block] = await Promise.all([pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "pendingCount" }), pub.getBlock()]);
  const ids: bigint[] = [];
  for (let id = count; id > 0n && id > count - look; id--) ids.push(id);
  const rows = await Promise.all(ids.map((id) => pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "pending", args: [id] })));
  let n = 0;
  for (const o of owners) {
    const waiting = ids
      .map((id, i) => ({ id, p: rows[i] }))
      .filter(({ p }) => p.status === 1 && p.mandateId === o.mandateId)
      .sort((a, b) => Number(a.id - b.id)); // oldest first
    const crowded = waiting.length >= 5;
    for (const [i, { id, p }] of waiting.entries()) {
      const stale = block.timestamp - BigInt(p.at) > BigInt(olderThanSeconds);
      if (!stale && !(crowded && i < waiting.length - 3)) continue;
      if ((await cancelHeld(net, vault, o.agent, id)).outcome === "done") n++;
    }
  }
  return n;
}
