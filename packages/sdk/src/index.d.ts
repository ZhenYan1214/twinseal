import type { Abi, Address, Hex, PublicClient, WalletClient } from "viem";

export declare const vaultAbi: Abi;
export type Reason =
  | "None" | "Revoked" | "Expired" | "PayeeNotAllowed" | "OverPerPaymentCap" | "OverDailyCap"
  | "OverTotalCap" | "InsufficientBalance" | "ZeroAmount" | "DuplicateRef" | "TooManyHeld"
  | "FlaggedPayee" | "OverOpenCap" | "OverOpenDailyCap";
export declare const sentinelAbi: Abi;
export type PayeeStanding = "Unknown" | "Trusted" | "Disputed" | "Flagged";
export declare const PAYEE_STATUS: readonly PayeeStanding[];
export declare const REASONS: readonly Reason[];
export declare const REASON_TEXT: Record<Reason, string>;
export declare function invoiceRef(invoice: string): Hex;

export declare class TwinSealError extends Error {
  /** The vault's custom error (NotAgent, UnknownMandate…) or ReplacedTransaction, RevertedOnChain, NoVaultEvent. */
  errorName: string;
}

export interface PaymentRequest {
  vault: Address;
  mandateId: Hex;
  payee: Address;
  /** In the token's smallest unit (tUSD8 has 6 decimals). */
  amount: bigint;
  /** The invoice ref: invoiceRef("INV-1"). */
  ref: Hex;
}

export interface PaymentOutcome {
  status: "paid" | "held" | "refused";
  reason?: Reason;
  text: string;
  requestId?: bigint;
  hash: Hex;
}

export declare function previewPayment(
  publicClient: PublicClient,
  req: PaymentRequest,
): Promise<{ allowed: boolean; outcome: "pay" | "hold" | "refuse"; reason: Reason; text: string }>;

export interface PayeeRecord {
  status: PayeeStanding;
  /** Owners who listed the payee or approved a payment to it. */
  vouches: number;
  /** Owners who rejected a payment to it and flagged it. */
  flags: number;
  /** Owners whose vault refused a payment to it. */
  attempts: number;
  /** Unix seconds of its first record, 0 if it has none. */
  firstSeen: number;
}
export declare function payeeStatus(publicClient: PublicClient, q: { vault: Address; payee: Address }): Promise<PayeeRecord>;

export declare function payFromMandate(
  req: PaymentRequest & { publicClient: PublicClient; walletClient: WalletClient; /** default true: Aevum takes legacy transactions only */ legacy?: boolean },
): Promise<PaymentOutcome>;

export declare function verifyPayment(
  publicClient: PublicClient,
  q: { vault: Address; hash: Hex; payee: Address; minAmount: bigint; ref?: Hex },
): Promise<{ paid: true; amount: bigint; mandateId: Hex } | { paid: false; why: string }>;

export interface ClaudeTool {
  definition: { name: "pay"; description: string; input_schema: Record<string, unknown> };
  run(input: unknown): Promise<{ content: string; isError: boolean; outcome?: PaymentOutcome }>;
}

export declare function claudePayTool(opts: {
  publicClient: PublicClient;
  walletClient: WalletClient;
  vault: Address;
  mandateId: Hex;
  decimals?: number;
  symbol?: string;
}): ClaudeTool;

export interface ClaudeCheckPayeeTool {
  definition: { name: "check_payee"; description: string; input_schema: Record<string, unknown> };
  run(input: unknown): Promise<{ content: string; isError: boolean; status?: PayeeRecord }>;
}
export declare function claudeCheckPayeeTool(opts: { publicClient: PublicClient; vault: Address }): ClaudeCheckPayeeTool;
