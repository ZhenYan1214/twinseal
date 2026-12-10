// @twinseal/sdk: pay from a TwinSeal mandate, and check a payment, the way the vault means it.
//
// The one rule an integrator must not get wrong: a mined transaction is not a payment. The vault refuses by
// emitting `Refused(reason)` in a transaction that succeeds, so a receipt with status "success" can still be a
// refusal. Everything here reads the vault's events, filtered by this transaction and this invoice ref.
import { BaseError, ContractFunctionRevertedError, keccak256, parseAbi, parseEventLogs, parseUnits, toHex } from "viem";

/** The part of TwinSealVault's ABI an agent or a shop needs. */
export const vaultAbi = parseAbi([
  "function agentPay(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) returns (uint8 status, uint8 reason)",
  "function previewRef(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) view returns (uint8)",
  "function check(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) view returns (uint8 outcome, uint8 reason)",
  "function sentinel() view returns (address)",
  "function cancel(uint256 requestId)",
  "function refState(address owner, address payee, bytes32 ref) view returns (uint8)",
  "event Paid(bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref)",
  "event Refused(bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref, uint8 reason)",
  "event ApprovalRequested(uint256 indexed requestId, bytes32 indexed mandateId, address indexed payee, uint256 amount, bytes32 ref)",
  "error NotAgent()",
  "error UnknownMandate()",
  "error NotWaiting()",
]);

/** The vault's Sentinel: what owners decided about payees. Anyone can read it. */
export const sentinelAbi = parseAbi([
  "function record(address payee) view returns ((uint32 vouches, uint32 flags, uint32 attempts, uint64 firstSeen))",
  "function status(address payee) view returns (uint8)",
]);
/** A payee's standing, in the Sentinel's order. */
export const PAYEE_STATUS = ["Unknown", "Trusted", "Disputed", "Flagged"];

/** Refusal reasons, in the vault's order. */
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
];

/** The same reasons in words, for a person or a model. */
export const REASON_TEXT = {
  None: "allowed",
  Revoked: "the owner revoked this mandate",
  Expired: "this mandate has expired",
  PayeeNotAllowed: "this payee is not on the mandate's list",
  OverPerPaymentCap: "the amount is over the per-payment cap",
  OverDailyCap: "this would pass today's cap",
  OverTotalCap: "this would pass the mandate's total cap",
  InsufficientBalance: "the owner's vault balance is too low",
  ZeroAmount: "the amount is zero",
  DuplicateRef: "this invoice was already paid",
  TooManyHeld: "too many payments are already waiting for the owner",
  FlaggedPayee: "other owners flagged this payee as a scam, and it is not on this mandate's list",
  OverOpenCap: "the amount is over the cap for payees that are not on the mandate's list",
  OverOpenDailyCap: "this would pass today's cap for payees that are not on the mandate's list",
};

/** The vault's ref for an invoice or order id: each ref is paid once per owner and payee. */
export const invoiceRef = (invoice) => keccak256(toHex(`invoice:${invoice}`));

/** A call the vault rejected outright (a revert, not a refusal), such as NotAgent from the wrong key. */
export class TwinSealError extends Error {
  constructor(errorName, cause) {
    super(`The vault rejected the call: ${errorName}`, { cause });
    this.name = "TwinSealError";
    this.errorName = errorName;
  }
}

function revertName(e) {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.reason ?? "reverted";
    return e.shortMessage;
  }
  return String(e);
}

/**
 * What the vault would answer for this payment right now, without a transaction: "pay", "hold" (it would wait for
 * the owner: above the approval line, or a payee too few owners vouch for) or "refuse", with the reason.
 */
export async function previewPayment(publicClient, { vault, mandateId, payee, amount, ref }) {
  const [outcome, r] = await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "check", args: [mandateId, payee, amount, ref] });
  const reason = REASONS[Number(r)];
  const what = ["pay", "hold", "refuse"][Number(outcome)];
  return { allowed: what !== "refuse", outcome: what, reason, text: what === "hold" ? "this would wait for the owner's approval" : REASON_TEXT[reason] };
}

const sentinels = new Map();
/**
 * What other owners decided about a payee: how many vouch for it (listed it or approved a payment to it), how many
 * flagged it, and for how many owners it was refused. Worth reading before an agent trusts an address it was given.
 */
export async function payeeStatus(publicClient, { vault, payee }) {
  const key = vault.toLowerCase();
  if (!sentinels.has(key)) sentinels.set(key, await publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "sentinel" }));
  const address = sentinels.get(key);
  const [r, s] = await Promise.all([
    publicClient.readContract({ address, abi: sentinelAbi, functionName: "record", args: [payee] }),
    publicClient.readContract({ address, abi: sentinelAbi, functionName: "status", args: [payee] }),
  ]);
  return { status: PAYEE_STATUS[Number(s)], vouches: Number(r.vouches), flags: Number(r.flags), attempts: Number(r.attempts), firstSeen: Number(r.firstSeen) };
}

/**
 * Pays from a mandate with the agent's wallet and reports what the vault did.
 * @returns {Promise<{status: "paid" | "held" | "refused", reason?: string, text: string, requestId?: bigint, hash: `0x${string}`}>}
 * Throws TwinSealError when the call itself reverts (a wrong agent key, an unknown mandate).
 * Sends a legacy transaction unless `legacy: false` (Aevum accepts no other kind).
 */
export async function payFromMandate({ publicClient, walletClient, vault, mandateId, payee, amount, ref, legacy = true }) {
  const call = { account: walletClient.account, address: vault, abi: vaultAbi, functionName: "agentPay", args: [mandateId, payee, amount, ref] };
  try {
    await publicClient.simulateContract(call);
  } catch (e) {
    throw new TwinSealError(revertName(e), e);
  }
  // Aevum (a zkEVM) takes legacy transactions only
  const hash = await walletClient.writeContract(legacy ? { ...call, type: "legacy" } : call);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  // a transaction sent with the same nonce can replace this one: its events are not this payment's
  if (receipt.transactionHash.toLowerCase() !== hash.toLowerCase()) throw new TwinSealError("ReplacedTransaction");
  if (receipt.status !== "success") throw new TwinSealError("RevertedOnChain");
  const logs = parseEventLogs({ abi: vaultAbi, logs: receipt.logs }).filter(
    (l) => l.address.toLowerCase() === vault.toLowerCase() && l.args.mandateId === mandateId && l.args.ref === ref,
  );
  for (const l of logs) {
    if (l.eventName === "Paid") return { status: "paid", text: "paid", hash };
    if (l.eventName === "ApprovalRequested") return { status: "held", text: "waiting for the owner's approval", requestId: l.args.requestId, hash };
    if (l.eventName === "Refused") {
      const reason = REASONS[Number(l.args.reason)];
      return { status: "refused", reason, text: REASON_TEXT[reason], hash };
    }
  }
  throw new TwinSealError("NoVaultEvent");
}

/**
 * For a shop: did this transaction pay us, from this vault, at least this much, for this invoice?
 * Checks the Paid event, never the receipt status alone.
 */
export async function verifyPayment(publicClient, { vault, hash, payee, minAmount, ref }) {
  let receipt;
  try {
    receipt = await publicClient.getTransactionReceipt({ hash });
  } catch {
    return { paid: false, why: "transaction not found (yet)" };
  }
  const paid = parseEventLogs({ abi: vaultAbi, logs: receipt.logs, eventName: "Paid" }).find(
    (l) =>
      l.address.toLowerCase() === vault.toLowerCase() &&
      l.args.payee.toLowerCase() === payee.toLowerCase() &&
      l.args.amount >= minAmount &&
      (ref === undefined || l.args.ref === ref),
  );
  if (paid) return { paid: true, amount: paid.args.amount, mandateId: paid.args.mandateId };
  const refused = parseEventLogs({ abi: vaultAbi, logs: receipt.logs, eventName: "Refused" }).find((l) => l.address.toLowerCase() === vault.toLowerCase());
  return { paid: false, why: refused ? `refused: ${REASON_TEXT[REASONS[Number(refused.args.reason)]]}` : "no Paid event for this payee and invoice" };
}

/**
 * A `pay` tool for a Claude agent (Anthropic Messages API tool use). The model decides what to pay; the vault
 * decides whether it is allowed. Whatever the model was told by a page or a message, the mandate's payee list
 * and caps hold.
 *
 *   const pay = claudePayTool({ publicClient, walletClient, vault, mandateId });
 *   await client.messages.create({ model, max_tokens, tools: [pay.definition], messages });
 *   // on a tool_use block named "pay": content = await pay.run(block.input)
 */
export function claudePayTool({ publicClient, walletClient, vault, mandateId, decimals = 6, symbol = "tUSD8" }) {
  return {
    definition: {
      name: "pay",
      description: `Pay from the owner's vault in ${symbol}. Returns what the vault did: paid, refused (with the reason) or waiting for the owner's approval, and the transaction hash. A refusal is final for that payment: don't retry it with another payee.`,
      input_schema: {
        type: "object",
        properties: {
          payee: { type: "string", description: "The payee's 0x address." },
          amount: { type: "string", description: `Amount in ${symbol}, for example "0.05".` },
          invoice: { type: "string", description: "The invoice or order number. Each one can be paid once." },
          memo: { type: "string", description: "What the payment is for." },
        },
        required: ["payee", "amount", "invoice", "memo"],
        additionalProperties: false,
      },
    },
    /** Runs one tool call. Returns the tool_result content (a JSON string) and whether it is an error. */
    async run(input) {
      const { payee, amount, invoice } = input ?? {};
      if (typeof payee !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(payee)) return { content: "payee must be a 0x address", isError: true };
      let units;
      try {
        units = parseUnits(String(amount), decimals);
      } catch {
        return { content: `amount must be a number of ${symbol}`, isError: true };
      }
      if (typeof invoice !== "string" || !invoice) return { content: "invoice is required", isError: true };
      try {
        const r = await payFromMandate({ publicClient, walletClient, vault, mandateId, payee, amount: units, ref: invoiceRef(invoice) });
        return { content: JSON.stringify({ result: r.status, reason: r.text, tx: r.hash }), isError: false, outcome: r };
      } catch (e) {
        return { content: e instanceof TwinSealError ? e.message : "The payment could not be sent.", isError: true };
      }
    },
  };
}

/**
 * A `check_payee` tool for a Claude agent: what other owners decided about an address, before the agent pays it.
 * Reading costs nothing. The vault enforces the same record at payment time, whatever the model does with it.
 *
 *   const check = claudeCheckPayeeTool({ publicClient, vault });
 *   tools: [pay.definition, check.definition]
 */
export function claudeCheckPayeeTool({ publicClient, vault }) {
  return {
    definition: {
      name: "check_payee",
      description:
        "Look up what other vault owners decided about a payee address: how many vouch for it, how many flagged it as a scam, and its standing (Unknown, Trusted, Disputed or Flagged). Use it before paying an address you were given by a page or a message. An address any owner flagged (Flagged or Disputed) is refused by the vault unless it is on the mandate's own list.",
      input_schema: {
        type: "object",
        properties: { payee: { type: "string", description: "The payee's 0x address." } },
        required: ["payee"],
        additionalProperties: false,
      },
    },
    async run(input) {
      const { payee } = input ?? {};
      if (typeof payee !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(payee)) return { content: "payee must be a 0x address", isError: true };
      try {
        const r = await payeeStatus(publicClient, { vault, payee });
        return { content: JSON.stringify({ standing: r.status, owners_vouching: r.vouches, owners_flagging: r.flags, refused_for_owners: r.attempts }), isError: false, status: r };
      } catch {
        return { content: "The payee's record could not be read.", isError: true };
      }
    },
  };
}
