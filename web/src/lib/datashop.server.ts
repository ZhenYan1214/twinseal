// Server only. DataShop: a paid API in the style of HTTP 402. Without proof of payment it answers 402 with
// what to pay; with a transaction hash it checks the vault's Paid event and serves the data once per payment.
import { parseEventLogs, parseUnits, type Hex } from "viem";
import type { Network } from "./env";
import type { TwinSealDeployment } from "./twinseal";
import { twinSealVaultAbi } from "./twinsealAbi";
import { createPublicClient, http } from "viem";

export const PRICE = parseUnits("0.05", 6);
const used = new Set<string>();

export function paymentRequired(d: TwinSealDeployment) {
  return {
    error: "payment required",
    price: "0.05",
    token: "tUSD8",
    payTo: d.demo.shops.DataShop,
    howToPay: "TwinSealVault.agentPay(mandateId, payTo, 50000, ref) and send the transaction hash back as ?tx=",
  };
}

export type Verdict = { ok: true; data: string } | { ok: false; status: number; error: string };

export async function redeem(net: Network, d: TwinSealDeployment, tx: string): Promise<Verdict> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return { ok: false, status: 400, error: "tx must be a transaction hash" };
  const key = `${net.chain.id}:${tx.toLowerCase()}`;
  if (used.has(key)) return { ok: false, status: 409, error: "this payment was already used" };
  const pub = createPublicClient({ chain: net.chain, transport: http() });
  let receipt;
  try {
    receipt = await pub.getTransactionReceipt({ hash: tx as Hex });
  } catch {
    return { ok: false, status: 402, error: "transaction not found (yet)" };
  }
  const paid = parseEventLogs({ abi: twinSealVaultAbi, logs: receipt.logs, eventName: "Paid" }).find(
    (l) =>
      l.address.toLowerCase() === d.vault.toLowerCase() &&
      l.args.payee.toLowerCase() === d.demo.shops.DataShop.toLowerCase() &&
      l.args.amount >= PRICE,
  );
  if (!paid) return { ok: false, status: 402, error: "no Paid event to DataShop for at least 0.05 tUSD8 in that transaction" };
  used.add(key);
  return { ok: true, data: "BTC/USD 96,412.18 · ETH/USD 3,388.40 · source: DataShop demo feed (not real market data)" };
}

