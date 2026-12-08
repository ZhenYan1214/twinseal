"use client";

import { MAX_LOG_RANGE } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import { parseEventLogs, type Log, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { useNetwork } from "@/lib/network";
import { twinSealOn } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";
import type { RawLog } from "@/lib/vaultLog.server";

type VaultLog = ReturnType<typeof parseEventLogs<typeof twinSealVaultAbi>>;
/** What each page load has read so far, per chain and vault: later refreshes only fetch the new blocks. */
const seen = new Map<string, { head: bigint; logs: VaultLog }>();

/**
 * Every TwinSealVault event since the vault was deployed, oldest first.
 * Read from the site's /api/log, which keeps the log on the server so no visitor walks the whole chain;
 * each refresh asks only for blocks after the last one it has. If that route isn't there (a static export,
 * or the server can't reach the node), the browser reads the chain itself, in ≤1,000-block requests.
 */
export function useVaultLog() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const client = usePublicClient({ chainId: net.chain.id }) as PublicClient | undefined;
  return useQuery({
    queryKey: ["vault-log", net.chain.id, d?.vault],
    enabled: Boolean(client && d),
    refetchInterval: 20_000,
    queryFn: async () => {
      const key = `${net.chain.id}:${d!.vault.toLowerCase()}`;
      const prev = seen.get(key);
      const next = (await fromServer(net.chain.id, prev)) ?? (await fromChain(client!, d!.vault, BigInt(d!.deployBlock ?? 0), prev));
      seen.set(key, next);
      return next;
    },
  });
}

async function fromServer(chainId: number, prev: { head: bigint; logs: VaultLog } | undefined) {
  try {
    const res = await fetch(`/api/log?chainId=${chainId}${prev ? `&after=${prev.head}` : ""}`, { cache: "no-store" });
    if (!res.ok || !(res.headers.get("content-type") ?? "").includes("json")) return undefined;
    const j = (await res.json()) as { head: string; full: boolean; logs: RawLog[] };
    const raw = j.logs.map((l) => ({ ...l, blockNumber: BigInt(l.blockNumber) })) as unknown as Log[];
    const logs = raw.length ? parseEventLogs({ abi: twinSealVaultAbi, logs: raw }) : [];
    return { head: BigInt(j.head), logs: j.full || !prev ? logs : [...prev.logs, ...logs] };
  } catch {
    return undefined;
  }
}

async function fromChain(client: PublicClient, vault: `0x${string}`, deployBlock: bigint, prev: { head: bigint; logs: VaultLog } | undefined) {
  const head = await client.getBlockNumber();
  // a restarted local chain goes back to a lower block: start over
  const resume = prev && prev.head < head + 1n;
  const raw = [];
  for (let start = resume ? prev.head + 1n : deployBlock; start <= head; start += MAX_LOG_RANGE) {
    const stop = start + MAX_LOG_RANGE - 1n > head ? head : start + MAX_LOG_RANGE - 1n;
    raw.push(...(await client.getLogs({ address: vault, fromBlock: start, toBlock: stop })));
  }
  const base = resume ? prev.logs : [];
  const logs = raw.length ? [...base, ...parseEventLogs({ abi: twinSealVaultAbi, logs: raw })] : base;
  return { head, logs };
}
