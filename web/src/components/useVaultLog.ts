"use client";

import { MAX_LOG_RANGE } from "@aevum-kit/aevum";
import { useQuery } from "@tanstack/react-query";
import { parseEventLogs, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { useNetwork } from "@/lib/network";
import { twinSealOn } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";

type VaultLog = ReturnType<typeof parseEventLogs<typeof twinSealVaultAbi>>;
/** What each page load has read so far, per chain and vault: later refreshes only fetch the new blocks. */
const seen = new Map<string, { head: bigint; logs: VaultLog }>();

/** Every TwinSealVault event since the vault was deployed, oldest first, in ≤1,000-block requests (Aevum's limit).
 *  The first read walks from the deploy block; every refresh after that reads only blocks it hasn't seen. */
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
      const head = await client!.getBlockNumber();
      const prev = seen.get(key);
      // a restarted local chain goes back to a lower block: start over
      const from = prev && prev.head < head + 1n ? prev.head + 1n : BigInt(d!.deployBlock ?? 0);
      const base = prev && prev.head < head + 1n ? prev.logs : [];
      const raw = [];
      for (let start = from; start <= head; start += MAX_LOG_RANGE) {
        const stop = start + MAX_LOG_RANGE - 1n > head ? head : start + MAX_LOG_RANGE - 1n;
        raw.push(...(await client!.getLogs({ address: d!.vault, fromBlock: start, toBlock: stop })));
      }
      const logs = raw.length ? [...base, ...parseEventLogs({ abi: twinSealVaultAbi, logs: raw })] : base;
      seen.set(key, { head, logs });
      return { head, logs };
    },
  });
}
