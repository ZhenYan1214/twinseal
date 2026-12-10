import { isAddress, parseUnits, zeroAddress } from "viem";
import { usd } from "./twinseal";

/** The mandate form as the owner typed it. Amounts are tUSD8 strings, `days` a number of days. */
export interface MandateForm {
  agent: string;
  payees: string[];
  perPayment: string;
  daily: string;
  total: string;
  threshold: string;
  days: string;
  /** Open spending: the most per payment and per day to payees that aren't on the list, and how many owners must vouch. */
  openCap: string;
  openDaily: string;
  openTrust: string;
}
export type MandateField = keyof MandateForm;
export interface Issue {
  field: MandateField;
  text: string;
}

const MAX_U128 = (1n << 128n) - 1n;
const AMOUNT = /^\d+(\.\d{1,6})?$/;
const amount = (v: string): bigint | null => {
  const s = v.trim();
  if (!AMOUNT.test(s)) return null;
  const n = parseUnits(s, 6);
  return n > MAX_U128 ? null : n;
};

/**
 * Checks the form before the owner signs.
 * - `errors` are what the vault would reject (createMandate reverts) or what can't be encoded: signing stays off.
 * - `warnings` are legal but probably not what the owner meant: a cap that another cap overrides, an approval line
 *   nothing can reach, an agent that can pay itself. The owner may still sign.
 */
export function checkMandate(f: MandateForm, ctx: { owner?: string; vault: string; balance?: bigint; open?: boolean }) {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const same = (a?: string, b?: string) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());

  // who
  const agent = f.agent.trim();
  if (!isAddress(agent)) errors.push({ field: "agent", text: "Enter the agent's 0x address." });
  else if (same(agent, zeroAddress)) errors.push({ field: "agent", text: "The zero address can't be an agent." });
  else if (same(agent, ctx.owner)) warnings.push({ field: "agent", text: "This is your own wallet. Give the agent a key of its own, so a hacked agent never holds your wallet." });

  if (!f.payees.length && !ctx.open) errors.push({ field: "payees", text: "Add at least one payee, or let the agent pay shops other owners vouch for (below)." });
  if (f.payees.length > 16) errors.push({ field: "payees", text: "At most 16 payees." });
  for (const p of f.payees) {
    if (!isAddress(p)) errors.push({ field: "payees", text: `${p} isn't a 0x address.` });
    else if (same(p, zeroAddress)) errors.push({ field: "payees", text: "The zero address can't be a payee." });
    else if (same(p, ctx.vault)) errors.push({ field: "payees", text: "The vault itself can't be a payee: the money would be stuck." });
  }
  if (isAddress(agent) && f.payees.some((p) => same(p, agent)))
    warnings.push({ field: "payees", text: "The agent is on its own payee list, so it can pay itself, up to your limits." });

  // how much
  const per = amount(f.perPayment);
  const thr = amount(f.threshold);
  const day = amount(f.daily);
  const tot = amount(f.total);
  const bad = "Enter an amount like 0.25 (at most 6 decimals).";
  if (per === null) errors.push({ field: "perPayment", text: bad });
  if (thr === null) errors.push({ field: "threshold", text: bad });
  if (day === null) errors.push({ field: "daily", text: bad });
  if (tot === null) errors.push({ field: "total", text: bad });

  const zero = [
    ["perPayment", per],
    ["daily", day],
    ["total", tot],
  ] as const;
  for (const [field, v] of zero) if (v === 0n) warnings.push({ field, text: "With 0 here the agent can't pay anything." });

  if (per && day && per > day)
    warnings.push({ field: "perPayment", text: `Above the daily limit, so ${usd(day)} is what really caps one payment.` });
  if (day && tot && day > tot) warnings.push({ field: "daily", text: `Above the total, so the total (${usd(tot)}) runs out first.` });
  if (per && thr !== null && thr >= per)
    warnings.push({ field: "threshold", text: `At or above the per-payment limit (${usd(per)}), so nothing will ever wait for you. Set it lower to approve big payments yourself.` });
  else if (thr === 0n) warnings.push({ field: "threshold", text: "Every payment will wait for you to approve it." });
  if (tot && ctx.balance !== undefined && tot > ctx.balance)
    warnings.push({ field: "total", text: `The vault holds ${usd(ctx.balance)}. Payments are refused once it runs dry; add more in step 2.` });

  // payees that aren't on the list
  if (ctx.open) {
    const cap = amount(f.openCap);
    const openDay = amount(f.openDaily);
    if (cap === null) errors.push({ field: "openCap", text: bad });
    else if (cap === 0n) errors.push({ field: "openCap", text: "Enter more than 0, or switch this off." });
    if (openDay === null) errors.push({ field: "openDaily", text: bad });
    else if (cap && openDay < cap) errors.push({ field: "openDaily", text: `At least one payment's worth (${usd(cap)}).` });
    const trust = f.openTrust.trim();
    if (!/^\d+$/.test(trust) || Number(trust) < 1 || Number(trust) > 4_294_967_295)
      errors.push({ field: "openTrust", text: "A whole number, at least 1. An address nobody vouches for always waits for you." });
    else if (Number(trust) === 1) warnings.push({ field: "openTrust", text: "One owner's word is enough to pay. Two or more is harder to game." });
    if (cap && per && cap > per) warnings.push({ field: "openCap", text: `Above the per-payment limit, so ${usd(per)} is what really caps it.` });
    if (openDay && day && openDay > day) warnings.push({ field: "openDaily", text: `Above the daily limit, so ${usd(day)} is what really caps the day.` });
  }

  // until when
  const days = Number(f.days);
  if (!f.days.trim() || !Number.isFinite(days) || Math.round(days * 86400) < 60) errors.push({ field: "days", text: "Enter how many days, more than zero." });
  else if (days > 36_500) errors.push({ field: "days", text: "At most 100 years." });
  else if (days > 365) warnings.push({ field: "days", text: "Rules that last over a year are easy to forget. A shorter period you renew is safer." });

  return { errors, warnings };
}
