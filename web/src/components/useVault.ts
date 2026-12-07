"use client";

import { useQuery } from "@tanstack/react-query";
import type { PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { useNetwork } from "@/lib/network";
import { twinSealOn } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";

/** The demo mandate and the owner's vault balance, read straight from the chain. */
export function useDemoVault() {
  const { net } = useNetwork();
  const d = twinSealOn(net.key);
  const client = usePublicClient({ chainId: net.chain.id }) as PublicClient | undefined;
  const q = useQuery({
    queryKey: ["demo-vault", net.chain.id, d?.vault, d?.demo.mandateId],
    enabled: Boolean(client && d),
    refetchInterval: 15_000,
    queryFn: async () => {
      const [m, acct, block] = await Promise.all([
        client!.readContract({ address: d!.vault, abi: twinSealVaultAbi, functionName: "mandate", args: [d!.demo.mandateId] }),
        client!.readContract({ address: d!.vault, abi: twinSealVaultAbi, functionName: "account", args: [d!.demo.owner] }),
        client!.getBlock(),
      ]);
      const today = block.timestamp / 86400n;
      return {
        mandate: m,
        balance: acct[0],
        spentToday: BigInt(m.day) === today ? m.spentToday : 0n,
      };
    },
  });
  return { net, d, ...q };
}
