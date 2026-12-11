import { isAddress, type Address, type Hex } from "viem";
import type { NetworkKey } from "./env";
import { aevumDeployment } from "./deployment.aevum";

type Caps = { perPaymentCap: string; dailyCap: string; totalCap: string; approvalThreshold: string };
/** Open spending: what the agent may pay to payees that aren't on the owner's list. */
type OpenCaps = Caps & { openCap: string; openDailyCap: string; openTrust: number };
/** One more owner of the shared-defense scene, with their agent and their mandate. */
export interface SideOwner {
  owner: Address;
  agent: Address;
  mandateId: Hex;
  payees: readonly Address[];
}

/** What `pnpm --filter @twinseal/pq web-env` copies from deployments/<chainId>.json. Public data only. */
export interface TwinSealDeployment {
  vault: Address;
  /** The vault's Sentinel: what owners decided about payees. */
  sentinel?: Address;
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
    /** The shared-defense scene: Alice lists DataShop, Bob lists nobody; both allow open spending. */
    alice?: SideOwner;
    bob?: SideOwner;
    openCaps?: OpenCaps;
  };
  /** The public challenge: an agent whose private key is published on purpose, with a small mandate. */
  challenge?: {
    agent: Address;
    agentPrivateKey: Hex;
    mandateId: Hex;
    owner: Address;
    payees: readonly Address[];
    caps: OpenCaps;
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

// The testnet deployment is a committed file (public data), so the site needs no environment variable for it.
// NEXT_PUBLIC_* values must be written out in full so Next.js can inline them into the browser bundle.
const committed = aevumDeployment as unknown as TwinSealDeployment;
const byNetwork: Record<NetworkKey, TwinSealDeployment | undefined> = {
  aevum: isAddress(committed.vault) && committed.demo?.mandateId ? committed : parse(process.env.NEXT_PUBLIC_TWINSEAL_AEVUM),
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
  "FlaggedPayee",
  "OverOpenCap",
  "OverOpenDailyCap",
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
  FlaggedPayee: "other owners flagged this payee, and it is not on this mandate's list",
  OverOpenCap: "more than the cap for payees that aren't on the list",
  OverOpenDailyCap: "would go over today's cap for payees that aren't on the list",
};

/** A payee's standing in the Sentinel, in the order of Sentinel.Status. */
export const PAYEE_STATUS = ["Unknown", "Trusted", "Disputed", "Flagged"] as const;
export type PayeeStatus = (typeof PAYEE_STATUS)[number];

/** tUSD8 has 6 decimals. */
/** tUSD8 (6 decimals) for display: two decimals, or as many as it takes to show a small amount isn't zero. */
export const usd = (units: bigint | string | number) => {
  const n = Number(units) / 1e6;
  if (n !== 0 && Math.abs(n) < 0.01) return n.toFixed(6).replace(/0+$/, "");
  // for display only: thousands get separators (1,000,000.00)
  return Math.abs(n) >= 1000 ? n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : n.toFixed(2);
};
