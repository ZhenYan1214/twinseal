// Server only: the vault's event log, read once and shared by every visitor.
import { rpc } from "@/lib/rpc.server";
import { MAX_LOG_RANGE } from "@aevum-kit/aevum";
import { unstable_cache } from "next/cache";
import { createPublicClient, type Address, type Hex, type PublicClient } from "viem";
import { networkByChainId, type Network } from "./env";

/** One vault log, in a form JSON can carry (the block number as a string). The browser decodes it with the ABI. */
export interface RawLog {
  blockNumber: string;
  logIndex: number;
  transactionHash: Hex;
  topics: Hex[];
  data: Hex;
}

interface Cache {
  /** The last block read: every log up to and including it is in `logs`. */
  head: bigint;
  logs: RawLog[];
  /** When `head` was last the chain's head. 0 while a first read is still catching up. */
  at: number;
  /** True when the walk stopped early to answer in time: the caller should ask again for the rest. */
  partial?: boolean;
}

/**
 * Every visitor's browser used to walk the chain from the deploy block in 1,000-block requests (Aevum's limit),
 * one after another. Aevum makes about one block a second, so a week after deploying that is ~600 requests.
 * Here the server walks once, keeps what it read in memory, and after that reads only the new blocks.
 *
 * That copy is in memory, like the rate limits: on a serverless host each instance keeps its own, and a cold
 * instance starts from the deploy block again. The chain grows by about 86 ranges a day, so that walk would
 * take longer every week. Two things keep it short:
 *  - Old blocks don't change, so the log of each closed chunk (CHUNK blocks, about 14 hours) is read once and
 *    kept in Next's data cache, which outlives instances and deployments. A cold instance reads those back and
 *    walks only the last, open part of the chain.
 *  - The walk sends several ranges at once, and stops after WALK_BUDGET_MS with what it has (`partial`);
 *    progress is kept, and the next call carries on where it stopped.
 */
const caches = new Map<string, Cache>();
const inflight = new Map<string, Promise<Cache>>();
/** A cache this fresh is answered as it is; a busy page does not ask the node for the head on every request. */
const FRESH_MS = 3_000;
/** Ranges read at once. Aevum's public RPC answers 32 at a time without errors (measured: ~170 ranges a second). */
const PARALLEL = 32;
/** Blocks in one cached chunk. */
const CHUNK = 50_000n;
/** Cached chunks read at once; a chunk that isn't cached yet sends PARALLEL / CHUNKS_AT_ONCE ranges at a time. */
const CHUNKS_AT_ONCE = 4;
/** A chunk is closed, and may be cached for good, once it ends this far below the head. */
const SETTLED = 300n;
/** Well inside the route's maxDuration (60 s). */
const WALK_BUDGET_MS = 35_000;

export function vaultLog(net: Network, vault: Address, deployBlock?: number): Promise<Cache> {
  const key = `${net.chain.id}:${vault.toLowerCase()}`;
  const cached = caches.get(key);
  if (cached && !cached.partial && Date.now() - cached.at < FRESH_MS) return Promise.resolve(cached);
  // one walk at a time per vault: concurrent visitors wait for the same one
  let run = inflight.get(key);
  if (!run) {
    run = refresh(key, net, vault, deployBlock).finally(() => inflight.delete(key));
    inflight.set(key, run);
  }
  return run;
}

/** The vault's logs in [from, to], read in ≤1,000-block ranges, `parallel` at a time. */
async function walk(pub: PublicClient, vault: Address, from: bigint, to: bigint, parallel: number): Promise<RawLog[]> {
  const logs: RawLog[] = [];
  while (from <= to) {
    const ranges: [bigint, bigint][] = [];
    for (let i = 0; i < parallel && from <= to; i++) {
      const stop = from + MAX_LOG_RANGE - 1n > to ? to : from + MAX_LOG_RANGE - 1n;
      ranges.push([from, stop]);
      from = stop + 1n;
    }
    const batches = await Promise.all(ranges.map(([f, t]) => pub.getLogs({ address: vault, fromBlock: f, toBlock: t })));
    for (const raw of batches)
      for (const l of raw) {
        if (l.blockNumber === null || l.logIndex === null || l.transactionHash === null) continue; // pending logs only
        logs.push({ blockNumber: l.blockNumber.toString(), logIndex: l.logIndex, transactionHash: l.transactionHash, topics: l.topics, data: l.data });
      }
  }
  return logs;
}

/**
 * One closed chunk, kept for good: the arguments are the cache key. A failed read throws and is not stored.
 * Block numbers are plain numbers here because the key is built with JSON.
 */
const closedChunk = unstable_cache(
  async (chainId: number, vault: Address, from: number, to: number): Promise<RawLog[]> => {
    const net = networkByChainId(chainId);
    if (!net) throw new Error(`unknown chain ${chainId}`);
    const pub = createPublicClient({ chain: net.chain, transport: rpc() }) as PublicClient;
    return walk(pub, vault, BigInt(from), BigInt(to), PARALLEL / CHUNKS_AT_ONCE);
  },
  ["vault-log-chunk-v1"],
  { revalidate: false },
);

async function refresh(key: string, net: Network, vault: Address, deployBlock?: number): Promise<Cache> {
  const started = Date.now();
  const pub = createPublicClient({ chain: net.chain, transport: rpc() }) as PublicClient;
  const head = await pub.getBlockNumber();
  const prev = caches.get(key);
  // a restarted local chain goes back to a lower block: start over
  const resume = prev !== undefined && prev.head <= head;
  const first = BigInt(deployBlock ?? 0);
  let from = resume ? prev.head + 1n : first;
  const logs = resume ? prev.logs : [];
  const outOfTime = () => Date.now() - started > WALK_BUDGET_MS;
  const stopHere = () => {
    const part = { head: from - 1n, logs, at: 0, partial: true };
    caches.set(key, part);
    return part;
  };

  // Closed chunks, from the data cache. Only on the public chain: a restarted anvil or fork reuses the same addresses and
  // block numbers for a different history.
  if (net.key === "aevum" && deployBlock !== undefined) {
    const closed = (start: bigint) => (start - first) % CHUNK === 0n && start + CHUNK - 1n + SETTLED <= head;
    while (closed(from)) {
      if (outOfTime()) return stopHere();
      const starts: bigint[] = [];
      for (let s = from; starts.length < CHUNKS_AT_ONCE && closed(s); s += CHUNK) starts.push(s);
      const chunks = await Promise.all(starts.map((s) => closedChunk(net.chain.id, vault, Number(s), Number(s + CHUNK - 1n))));
      for (const c of chunks) logs.push(...c);
      from = starts[starts.length - 1] + CHUNK;
      caches.set(key, { head: from - 1n, logs, at: 0, partial: true });
    }
  }

  // The open part of the chain, straight from the node.
  while (from <= head) {
    if (outOfTime()) return stopHere();
    const to = from + MAX_LOG_RANGE * BigInt(PARALLEL) - 1n > head ? head : from + MAX_LOG_RANGE * BigInt(PARALLEL) - 1n;
    logs.push(...(await walk(pub, vault, from, to, PARALLEL)));
    from = to + 1n;
    caches.set(key, { head: from - 1n, logs, at: from > head ? Date.now() : 0, partial: from <= head });
  }
  const done = { head, logs, at: Date.now() };
  caches.set(key, done);
  return done;
}
