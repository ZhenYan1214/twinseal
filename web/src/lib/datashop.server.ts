// Server only. DataShop: a paid API in the style of HTTP 402. Without proof of payment it answers 402 with
// what to pay and an invoice number; with a transaction hash it checks the vault's Paid event and serves the data
// once per payment. The shop also remembers which of its invoices are settled: the vault already refuses a second
// payment of the same invoice from the same owner, and this catches the rest (another owner, or a payment made
// outside the vault). The demo keeps this in memory; a real shop keeps it in its database.
import { rpc } from "@/lib/rpc.server";
import { parseEventLogs, parseUnits, type Hex } from "viem";
import type { Network } from "./env";
import type { TwinSealDeployment } from "./twinseal";
import { twinSealVaultAbi } from "./twinsealAbi";
import { keccak256, toHex } from "viem";
import { createPublicClient } from "viem";

export const PRICE = parseUnits("0.05", 6);
const used = new Set<string>();
/** invoice number → the transaction that settled it */
const settled = new Map<string, string>();

/** The vault ref for an invoice number. */
export const invoiceRef = (invoice: string) => keccak256(toHex(`invoice:${invoice}`));

/** A new invoice number from the shop. */
export function issueInvoice() {
  return `DS-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`;
}

export function paymentRequired(d: TwinSealDeployment, invoice = issueInvoice()) {
  return {
    error: "payment required",
    price: "0.05",
    token: "tUSD8",
    payTo: d.demo.shops.DataShop,
    invoice,
    ref: invoiceRef(invoice),
    howToPay: "TwinSealVault.agentPay(mandateId, payTo, 50000, ref) and send the transaction hash back as ?tx=…&invoice=…",
  };
}

export type Verdict = { ok: true; data: string } | { ok: false; status: number; error: string };

/** `invoice`, if given, must be the ref the payment carried: the shop serves the data for that bill only, and
 *  an invoice that another transaction already settled is reported as a duplicate payment. */
export async function redeem(net: Network, d: TwinSealDeployment, tx: string, invoice?: string): Promise<Verdict> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return { ok: false, status: 400, error: "tx must be a transaction hash" };
  // the invoice id never appears on chain (only its hash), so asking for it stops anyone redeeming a payment seen in the audit log
  if (!invoice) return { ok: false, status: 400, error: "invoice is required: pass the invoice id you paid" };
  const bill = `${net.chain.id}:${invoice}`;
  const key = `${net.chain.id}:${tx.toLowerCase()}`;
  if (used.has(key)) return { ok: false, status: 409, error: "this payment was already used" };
  const earlier = settled.get(bill);
  if (earlier && earlier !== key)
    return { ok: false, status: 409, error: `invoice ${invoice} was already settled by ${earlier.split(":")[1]}; this is a second payment for the same bill` };
  const pub = createPublicClient({ chain: net.chain, transport: rpc() });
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
      l.args.amount >= PRICE &&
      (!invoice || l.args.ref === invoiceRef(invoice)),
  );
  // a mined transaction is not a payment: a refused request also succeeds on chain, with a Refused event and no Paid one
  if (!paid) return { ok: false, status: 402, error: `no Paid event to DataShop for at least 0.05 tUSD8${invoice ? ` for invoice ${invoice}` : ""} in that transaction` };
  used.add(key);
  settled.set(bill, key);
  return { ok: true, data: "BTC/USD 96,412.18 · ETH/USD 3,388.40 · source: DataShop demo feed (not real market data)" };
}

