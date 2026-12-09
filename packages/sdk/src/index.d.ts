import type { Abi, Address, Hex, PublicClient, WalletClient } from "viem";

export declare const vaultAbi: Abi;
export type Reason =
  | "None" | "Revoked" | "Expired" | "PayeeNotAllowed" | "OverPerPaymentCap" | "OverDailyCap"
  | "OverTotalCap" | "InsufficientBalance" | "ZeroAmount" | "DuplicateRef" | "TooManyHeld";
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
): Promise<{ allowed: boolean; reason: Reason; text: string }>;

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
