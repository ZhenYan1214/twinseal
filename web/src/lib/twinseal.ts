import { isAddress, type Address, type Hex } from "viem";
import type { NetworkKey } from "./env";

type Caps = { perPaymentCap: string; dailyCap: string; totalCap: string; approvalThreshold: string };

/** What `pnpm --filter @twinseal/pq web-env` copies from deployments/<chainId>.json. Public data only. */
export interface TwinSealDeployment {
  vault: Address;
  verifier: Address;
  token: Address;
  deployBlock?: number;
  demo: {
    mandateId: Hex;
    /** Same payees, a 0.30 daily cap: the salami attack reaches it after three rows. */
    salamiMandateId?: Hex;
    revokedMandateId?: Hex;
    expiredMandateId?: Hex;
    owner: Address;
    agent: Address;
    shops: Record<string, Address>;
    caps: Caps;
    salamiCaps?: Caps;
    validUntil: number;
  };
}

function parse(raw: string | undefined): TwinSealDeployment | undefined {
  if (!raw) return undefined;
  try {
    const d = JSON.parse(raw) as TwinSealDeployment;
    return isAddress(d.vault) && d.demo?.mandateId ? d : undefined;
  } catch {
    return undefined;
  }
}

// NEXT_PUBLIC_* values must be written out in full so Next.js can inline them into the browser bundle.
const byNetwork: Record<NetworkKey, TwinSealDeployment | undefined> = {
  aevum: parse(process.env.NEXT_PUBLIC_TWINSEAL_AEVUM),
  fork: parse(process.env.NEXT_PUBLIC_TWINSEAL_FORK),
  local: parse(process.env.NEXT_PUBLIC_TWINSEAL_LOCAL),
};

export function twinSealOn(key: NetworkKey): TwinSealDeployment | undefined {
  return byNetwork[key];
}

/** Why the vault refused a payment, in the order of TwinSealVault.Reason. */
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
  "DuplicateRef",
  "TooManyHeld",
] as const;
export type ReasonName = (typeof REASONS)[number];

export const REASON_TEXT: Record<ReasonName, string> = {
  None: "",
  Revoked: "the owner revoked this mandate",
  Expired: "the mandate has expired",
  PayeeNotAllowed: "this payee is not on the mandate's list",
  OverPerPaymentCap: "more than the per-payment cap",
  OverDailyCap: "would go over today's cap",
  OverTotalCap: "would go over the mandate's total cap",
  InsufficientBalance: "the vault doesn't hold enough",
  ZeroAmount: "zero amount",
  DuplicateRef: "this invoice was already paid, or is waiting for the owner",
  TooManyHeld: "too many payments already waiting for the owner",
};

/** tUSD8 has 6 decimals. */
/** tUSD8 (6 decimals) for display: two decimals, or as many as it takes to show a small amount isn't zero. */
export const usd = (units: bigint | string | number) => {
  const n = Number(units) / 1e6;
  if (n !== 0 && Math.abs(n) < 0.01) return n.toFixed(6).replace(/0+$/, "");
  // for display only: thousands get separators (1,000,000.00)
  return Math.abs(n) >= 1000 ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : n.toFixed(2);
};
