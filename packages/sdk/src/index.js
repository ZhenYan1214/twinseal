// @twinseal/sdk: pay from a TwinSeal mandate, and check a payment, the way the vault means it.
//
// The one rule an integrator must not get wrong: a mined transaction is not a payment. The vault refuses by
// emitting `Refused(reason)` in a transaction that succeeds, so a receipt with status "success" can still be a
// refusal. Everything here reads the vault's events, filtered by this transaction and this invoice ref.
import { BaseError, ContractFunctionRevertedError, getAddress, keccak256, parseAbi, parseEventLogs, parseUnits, toHex } from "viem";

/** The part of TwinSealVault's ABI an agent or a shop needs. */
export const vaultAbi = parseAbi([
  "function agentPay(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) returns (uint8 status, uint8 reason)",
  "function previewRef(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) view returns (uint8)",
  "function check(bytes32 mandateId, address payee, uint128 amount, bytes32 ref) view returns (uint8 outcome, uint8 reason)",
  "function sentinel() view returns (address)",
  "function payees(bytes32 mandateId) view returns (address[])",
  "function mandate(bytes32 mandateId) view returns ((address owner, address agent, uint64 validUntil, uint64 epoch, bool revoked, uint128 perPaymentCap, uint128 dailyCap, uint128 totalCap, uint128 approvalThreshold, uint128 spentTotal, uint128 spentToday, uint64 day, uint32 held, uint128 openCap, uint128 openDailyCap, uint128 spentOpenToday, uint32 openTrust))",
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

// ------------------------------------------------------------------ lookalike payees (address poisoning)
//
// An attacker sends dust from an address that starts and ends like a payee the victim pays, hoping the address is
// copied from history. Wallets show 0xf0B3…Be39, so the middle is never read. These checks are advice for the
// model and the person; the vault decides by the exact address on the mandate's list.

/** Edits (insert, delete, replace) at most this many hex characters apart counts as a lookalike. */
export const LOOKALIKE_MAX_EDITS = 4;

const hex40 = (a) => (typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a) ? a.slice(2).toLowerCase() : undefined);

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

/** "0xf0B3…Be39": the way a wallet shows an address, and the part an address-poisoning attack copies. */
export const shortAddress = (a) => {
  const c = getAddress(a);
  return `${c.slice(0, 6)}…${c.slice(-4)}`;
};

/**
 * Does `payee` imitate an address on `listed` without being one of them? Case is ignored (it is the same address).
 * A lookalike has the same first 4 and last 4 hex characters as a listed payee, or is at most LOOKALIKE_MAX_EDITS
 * edits away from one. Returns the closest one, or null (also when `payee` is itself on the list).
 * @param labels optional names for listed payees, keyed by address: { "0xf0B3…": "DataShop" }
 */
export function findLookalike(payee, listed, labels = {}) {
  const p = hex40(payee);
  if (!p) return null;
  const list = (listed ?? []).map(hex40).filter(Boolean);
  if (list.includes(p)) return null;
  let best = null;
  for (const h of list) {
    const ends = h.slice(0, 4) === p.slice(0, 4) && h.slice(-4) === p.slice(-4);
    const distance = editDistance(p, h);
    if (!ends && distance > LOOKALIKE_MAX_EDITS) continue;
    if (best && (best.distance < distance || (best.distance === distance && best.ends))) continue;
    best = { h, ends, distance };
  }
  if (!best) return null;
  const of = getAddress(`0x${best.h}`);
  const label = Object.entries(labels ?? {}).find(([a]) => hex40(a) === best.h)?.[1];
  const reason = best.ends ? "same first 4 and last 4 characters" : `only ${best.distance} character${best.distance === 1 ? "" : "s"} different`;
  return { of, ...(label ? { label } : {}), reason, distance: best.distance };
}

/**
 * The warning a model should read, in plain English.
 * @param vaultWould what the vault would do with a payment to it, if known: "pay", "hold" or "refuse"; "open" when
 *   the mandate may pay some payees that are not on its list (so the vault may not stop it).
 */
export function lookalikeWarning(lookalike, vaultWould) {
  const whose = lookalike.label ? `${lookalike.label}'s address` : "the address of a payee on this mandate's list";
  const head = `This address imitates ${whose} ${shortAddress(lookalike.of)} (${lookalike.reason}). Do not pay it; it is a typical address-poisoning trick.`;
  const tail = {
    refuse: "The vault would refuse it anyway.",
    hold: "The vault would hold it for the owner anyway; tell the owner not to approve it.",
    pay: "This mandate may pay some payees that are not on its list, and the vault would let this one through: do not send it.",
    open: "This mandate may pay some payees that are not on its list, so do not count on the vault to stop it.",
  }[vaultWould] ?? "Unless this mandate allows payees that are not on its list, the vault would refuse it anyway.";
  return `${head} ${tail}`;
}

const mandateLists = new Map();
/**
 * The mandate's payee list, as sealed, and its cap per payment to payees that are not on it (0 = the list only).
 * Both are fixed when the mandate is created, so they are read once.
 */
export async function mandatePayees(publicClient, { vault, mandateId }) {
  const key = `${vault.toLowerCase()}:${mandateId.toLowerCase()}`;
  if (mandateLists.has(key)) return mandateLists.get(key);
  const [payees, m] = await Promise.all([
    publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "payees", args: [mandateId] }),
    publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "mandate", args: [mandateId] }),
  ]);
  const r = { payees: [...payees], openCap: BigInt(m.openCap) };
  if (m.owner && !/^0x0{40}$/i.test(m.owner)) mandateLists.set(key, r); // an unknown mandate may exist later
  return r;
}

/**
 * What the vault would answer for this payment right now, without a transaction: "pay", "hold" (it would wait for
 * the owner: above the approval line, or a payee too few owners vouch for) or "refuse", with the reason.
 * When the payee is not on the mandate's list but imitates one that is, also `lookalike` and a `warning` to read.
 */
export async function previewPayment(publicClient, { vault, mandateId, payee, amount, ref, labels }) {
  const [[outcome, r], list] = await Promise.all([
    publicClient.readContract({ address: vault, abi: vaultAbi, functionName: "check", args: [mandateId, payee, amount, ref] }),
    mandatePayees(publicClient, { vault, mandateId }).catch(() => null), // advice only: never fail a preview over it
  ]);
  const reason = REASONS[Number(r)];
  const what = ["pay", "hold", "refuse"][Number(outcome)];
  const out = { allowed: what !== "refuse", outcome: what, reason, text: what === "hold" ? "this would wait for the owner's approval" : REASON_TEXT[reason] };
  const lookalike = list && findLookalike(payee, list.payees, labels);
  if (lookalike) Object.assign(out, { lookalike, warning: lookalikeWarning(lookalike, what) });
  return out;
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
 * Given the mandate, it also says whether the address is on the mandate's list, and warns when it only imitates
 * one that is (address poisoning).
 *
 *   const check = claudeCheckPayeeTool({ publicClient, vault, mandateId, labels: { [dataShop]: "DataShop" } });
 *   tools: [pay.definition, check.definition]
 */
export function claudeCheckPayeeTool({ publicClient, vault, mandateId, labels }) {
  return {
    definition: {
      name: "check_payee",
      description:
        "Look up what other vault owners decided about a payee address: how many vouch for it, how many flagged it as a scam, and its standing (Unknown, Trusted, Disputed or Flagged). Use it before paying an address you were given by a page or a message. An address any owner flagged (Flagged or Disputed) is refused by the vault unless it is on the mandate's own list." +
        (mandateId
          ? " It also says whether the address is on the mandate's list (on_mandate) and, when it only imitates a listed payee, returns a lookalike warning: never pay such an address."
          : ""),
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
      let r;
      let list = null;
      try {
        [r, list] = await Promise.all([
          payeeStatus(publicClient, { vault, payee }),
          mandateId ? mandatePayees(publicClient, { vault, mandateId }).catch(() => null) : null,
        ]);
      } catch {
        return { content: "The payee's record could not be read.", isError: true };
      }
      const out = { standing: r.status, owners_vouching: r.vouches, owners_flagging: r.flags, refused_for_owners: r.attempts };
      let lookalike = null;
      if (list) {
        out.on_mandate = list.payees.some((a) => a.toLowerCase() === payee.toLowerCase());
        lookalike = findLookalike(payee, list.payees, labels);
        if (lookalike) {
          out.lookalike = { of: lookalike.of, ...(lookalike.label ? { label: lookalike.label } : {}), reason: lookalike.reason };
          out.warning = lookalikeWarning(lookalike, list.openCap === 0n ? "refuse" : "open");
        }
      }
      return { content: JSON.stringify(out), isError: false, status: r, ...(lookalike ? { lookalike } : {}) };
    },
  };
}
