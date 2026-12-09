// Server only: the vault's event log, read once and shared by every visitor.
import { MAX_LOG_RANGE } from "@aevum-kit/aevum";
import { createPublicClient, http, type Address, type Hex } from "viem";
import type { Network } from "./env";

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
 * In memory, like the rate limits: on a serverless host each instance keeps its own copy and a cold instance
 * walks from the deploy block again. So the walk sends several ranges at once, and stops after WALK_BUDGET_MS
 * with what it has (`partial`); progress is kept, and the next call carries on where it stopped.
 */
const caches = new Map<string, Cache>();
const inflight = new Map<string, Promise<Cache>>();
/** A cache this fresh is answered as it is; a busy page does not ask the node for the head on every request. */
const FRESH_MS = 3_000;
/** Ranges read at once. */
const PARALLEL = 8;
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

async function refresh(key: string, net: Network, vault: Address, deployBlock?: number): Promise<Cache> {
  const started = Date.now();
  const pub = createPublicClient({ chain: net.chain, transport: http() });
  const head = await pub.getBlockNumber();
  const prev = caches.get(key);
  // a restarted local chain goes back to a lower block: start over
  const resume = prev !== undefined && prev.head <= head;
  let from = resume ? prev.head + 1n : BigInt(deployBlock ?? 0);
  const logs = resume ? prev.logs : [];
  while (from <= head) {
    if (Date.now() - started > WALK_BUDGET_MS) {
      const part = { head: from - 1n, logs, at: 0, partial: true };
      caches.set(key, part);
      return part;
    }
    const ranges: [bigint, bigint][] = [];
    for (let i = 0; i < PARALLEL && from <= head; i++) {
      const to = from + MAX_LOG_RANGE - 1n > head ? head : from + MAX_LOG_RANGE - 1n;
      ranges.push([from, to]);
      from = to + 1n;
    }
    const batches = await Promise.all(ranges.map(([f, t]) => pub.getLogs({ address: vault, fromBlock: f, toBlock: t })));
    for (const raw of batches)
      for (const l of raw) {
        if (l.blockNumber === null || l.logIndex === null || l.transactionHash === null) continue; // pending logs only
        logs.push({ blockNumber: l.blockNumber.toString(), logIndex: l.logIndex, transactionHash: l.transactionHash, topics: l.topics, data: l.data });
      }
    caches.set(key, { head: from - 1n, logs, at: from > head ? Date.now() : 0, partial: from <= head });
  }
  const done = { head, logs, at: Date.now() };
  caches.set(key, done);
  return done;
}
