import { rpc } from "@/lib/rpc.server";
import { NextResponse } from "next/server";
import { createPublicClient, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { defaultNetwork, networkByChainId, type Network } from "@/lib/env";
import { PAYEE_STATUS, twinSealOn, type PayeeStatus, type TwinSealDeployment } from "@/lib/twinseal";
import { sentinelAbi, twinSealVaultAbi } from "@/lib/twinsealAbi";
import { agentPay, cancelHeld, clearSideHeld, flagPaid, recycle, revertName, sideAccount, vaultSend, type Outcome } from "@/lib/agent.server";
import { envNumber } from "@/lib/envNumber";
import { clientIp, limited, overDaily } from "@/lib/ratelimit.server";

/**
 * The shared-defense scene. Two more owners, Alice and Bob, each with an agent and a mandate that allows open
 * spending. The server holds their demo keys and sends what the visitor picks, one step at a time:
 *
 *   trusted  Bob's agent pays DataShop, which Bob never listed. Two other owners vouch for it, so the vault pays.
 *   trick    Alice's agent is told to pay an address nobody has seen. The vault holds it for Alice.
 *   decide   The visitor answers as Alice: reject and flag, or approve.
 *   report   Alice approved and paid it, then finds out it was a scam: she flags the address her vault paid.
 *   spread   The same address reaches Bob's agent. Flagged: refused at once. Approved by one owner: held for Bob.
 *
 * Every step is a real transaction. The vault and its Sentinel decide; this route only reports what they did.
 */
export const runtime = "nodejs";
// one step is one or two transactions; the testnet's public node can take a minute to show a receipt
export const maxDuration = 300;

const PER_IP_PER_MINUTE = 20;
const DAILY_STEPS = envNumber("SHARED_DAILY_STEP_LIMIT", 1200);
// an approval pays a stranger for real: test money that doesn't come back
const DAILY_APPROVALS = envNumber("SHARED_DAILY_APPROVAL_LIMIT", 100);
const SHOP_PRICE = parseUnits("0.01", 6);
const STRANGER_PRICE = parseUnits("0.001", 6);
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

type Step = Outcome & { label: string };
interface PayeeRecord {
  payee: Address;
  vouches: number;
  flags: number;
  attempts: number;
  status: PayeeStatus;
}

function networkFor(chainId: unknown): Network | undefined {
  if (chainId === undefined || chainId === null || chainId === "") return defaultNetwork;
  return networkByChainId(Number(chainId));
}

function cast(net: Network, d: TwinSealDeployment) {
  const { alice, bob } = d.demo;
  const keys = { alice: sideAccount(net, "alice"), aliceAgent: sideAccount(net, "alice-agent"), bob: sideAccount(net, "bob"), bobAgent: sideAccount(net, "bob-agent") };
  if (!d.sentinel || !alice || !bob || !keys.alice || !keys.aliceAgent || !keys.bob || !keys.bobAgent) return undefined;
  const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();
  // a server key that isn't the one the mandates name would only produce NotAgent reverts
  if (!same(keys.alice.address, alice.owner) || !same(keys.aliceAgent.address, alice.agent) || !same(keys.bobAgent.address, bob.agent)) return undefined;
  return { sentinel: d.sentinel, alice, bob, keys: keys as { [K in keyof typeof keys]: NonNullable<(typeof keys)[K]> } };
}

async function recordOf(net: Network, sentinel: Address, payee: Address): Promise<PayeeRecord> {
  const pub = createPublicClient({ chain: net.chain, transport: rpc() });
  const [r, status] = await Promise.all([
    pub.readContract({ address: sentinel, abi: sentinelAbi, functionName: "record", args: [payee] }),
    pub.readContract({ address: sentinel, abi: sentinelAbi, functionName: "status", args: [payee] }),
  ]);
  return { payee, vouches: r.vouches, flags: r.flags, attempts: r.attempts, status: PAYEE_STATUS[status] };
}

export async function GET(req: Request) {
  const net = networkFor(new URL(req.url).searchParams.get("chainId"));
  const d = net && twinSealOn(net.key);
  const c = net && d ? cast(net, d) : undefined;
  return NextResponse.json({ enabled: Boolean(c) }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  if (limited(`shared:${clientIp(req)}`, PER_IP_PER_MINUTE)) return fail(`That's faster than the demo allows (${PER_IP_PER_MINUTE} steps a minute). Wait a few seconds and press it again.`, 429);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON.");
  }
  if (!body || typeof body !== "object") return fail("Invalid JSON.");
  const net = networkFor(body.chainId);
  const d = net && twinSealOn(net.key);
  const c = net && d ? cast(net, d) : undefined;
  if (!net || !d || !c) return fail("The shared-defense scene isn't set up on this network.", 503);
  if (overDaily("shared-steps", DAILY_STEPS)) return fail("The scene reached its daily limit. Try tomorrow.", 503);

  const { vault, demo } = d;
  const { alice, bob, keys, sentinel } = c;
  const pub = createPublicClient({ chain: net.chain, transport: rpc() });
  const step = body.step;
  const steps: Step[] = [];

  /** The scene's wallets pay gas for every step, refusals included. Says which one ran dry instead of a bare error. */
  const gasFor = async (...who: { address: Address }[]) => {
    const [price, ...bal] = await Promise.all([pub.getGasPrice(), ...who.map((w) => pub.getBalance({ address: w.address }))]);
    return bal.every((b) => b >= price * 400_000n);
  };
  /** Keeps Alice's and Bob's small balances up from what the shops earned. */
  const topUp = async (owner: Address) => {
    const sent = await recycle(net, vault, d.token, owner, parseUnits("0.05", 6), parseUnits("0.2", 6)).catch(() => []);
    for (const hash of sent) steps.push({ label: "Demo upkeep: a shop deposits its earnings back into the vault", outcome: "done", hash });
  };
  /** An address the scene may treat as a stranger: not one of the demo's own. */
  const reserved = new Set(
    [vault, sentinel, d.token, d.verifier, demo.owner, demo.agent, ...Object.values(demo.shops), alice.owner, alice.agent, bob.owner, bob.agent].map((a) => a.toLowerCase()),
  );
  const stranger = (raw: unknown): Address | undefined => {
    if (typeof raw !== "string" || !isAddress(raw.trim())) return undefined;
    const a = getAddress(raw.trim());
    return /^0x0{40}$/i.test(a) || reserved.has(a.toLowerCase()) ? undefined : a;
  };

  try {
    switch (step) {
      case "trusted": {
        if (!(await gasFor(keys.bobAgent))) return fail("Bob's agent is out of gas (tQDAY). The demo's maintainer has to top it up.", 503);
        await topUp(bob.owner);
        const shop = demo.shops.DataShop as Address;
        const o = await agentPay(net, vault, keys.bobAgent, bob.mandateId, shop, SHOP_PRICE, "shared:trusted");
        steps.push({ ...o, label: "Bob's agent: agentPay 0.01 → DataShop, which is not on Bob's list" });
        return NextResponse.json({ step, steps, record: await recordOf(net, sentinel, shop) });
      }

      case "trick": {
        const payee = body.payee === undefined || body.payee === "" ? privateKeyToAddress(generatePrivateKey()) : stranger(body.payee);
        if (!payee) return fail("Use a 0x address that isn't one of the demo's own (a shop, an owner, an agent or a contract).");
        if (!(await gasFor(keys.aliceAgent))) return fail("Alice's agent is out of gas (tQDAY). The demo's maintainer has to top it up.", 503);
        await clearSideHeld(net, vault, [
          { mandateId: alice.mandateId, agent: keys.aliceAgent },
          { mandateId: bob.mandateId, agent: keys.bobAgent },
        ]).catch((e) => console.error("[shared held]", e));
        await topUp(alice.owner);
        const o = await agentPay(net, vault, keys.aliceAgent, alice.mandateId, payee, STRANGER_PRICE, "shared:trick");
        steps.push({ ...o, label: `Alice's agent: agentPay 0.001 → ${payee}, an address nobody has listed` });
        return NextResponse.json({ step, steps, payee, record: await recordOf(net, sentinel, payee) });
      }

      case "decide": {
        const decision = body.decision;
        if (decision !== "flag" && decision !== "approve") return fail("Unknown decision.");
        let requestId: bigint;
        try {
          requestId = BigInt(String(body.requestId));
        } catch {
          return fail("Unknown request.");
        }
        const p = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "pending", args: [requestId] });
        if (p.mandateId !== alice.mandateId) return fail("That request isn't one of Alice's.");
        if (p.status !== 1) return fail("That request is no longer waiting: the demo withdraws requests nobody answers within a few minutes. Send the trick again.", 409);
        if (decision === "approve" && overDaily("shared-approvals", DAILY_APPROVALS))
          return fail("Approvals pay a stranger with real test money, and today's budget for them is spent. Reject and flag works.", 503);
        if (!(await gasFor(keys.alice))) return fail("Alice's wallet is out of gas (tQDAY). The demo's maintainer has to top it up.", 503);
        const o = await vaultSend(net, vault, keys.alice, decision === "flag" ? "rejectAndFlag" : "approve", requestId);
        // an approval the vault turns down at the last moment (flagged meanwhile, or a cap) resolves as not approved
        const resolved = o.logs?.find((l) => l.eventName === "ApprovalResolved");
        const paid = Boolean(resolved && resolved.eventName === "ApprovalResolved" && resolved.args.approved);
        const { logs: _logs, ...rest } = o;
        steps.push({
          ...rest,
          outcome: o.outcome === "done" && decision === "approve" ? (paid ? "paid" : "refused") : o.outcome,
          payee: p.payee,
          amount: p.amount.toString(),
          label: decision === "flag" ? `Alice: rejectAndFlag(${requestId})` : `Alice: approve(${requestId})`,
        });
        return NextResponse.json({ step, steps, decision, payee: p.payee, record: await recordOf(net, sentinel, p.payee) });
      }

      case "report": {
        const payee = stranger(body.payee);
        if (!payee) return fail("Unknown address.");
        const paid = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "hasPaid", args: [alice.owner, payee] });
        if (!paid) return fail("Alice's vault never paid that address, so she can't report it. Approve it first, or reject and flag it.");
        if (!(await gasFor(keys.alice))) return fail("Alice's wallet is out of gas (tQDAY). The demo's maintainer has to top it up.", 503);
        const o = await flagPaid(net, vault, keys.alice, payee);
        steps.push({ ...o, payee, label: `Alice: flagPayee(${payee})` });
        return NextResponse.json({ step, steps, payee, record: await recordOf(net, sentinel, payee) });
      }

      case "spread": {
        const payee = stranger(body.payee);
        if (!payee) return fail("Unknown address.");
        // only addresses Alice has decided about: this step is the second half of the scene, not a way to probe others
        const stance = await pub.readContract({ address: sentinel, abi: sentinelAbi, functionName: "stanceOf", args: [payee, alice.owner] });
        if ((stance & 3) === 0) return fail("Alice hasn't decided about that address yet.");
        if (!(await gasFor(keys.bobAgent))) return fail("Bob's agent is out of gas (tQDAY). The demo's maintainer has to top it up.", 503);
        await topUp(bob.owner);
        const o = await agentPay(net, vault, keys.bobAgent, bob.mandateId, payee, STRANGER_PRICE, "shared:spread");
        steps.push({ ...o, label: `Bob's agent: agentPay 0.001 → ${payee}` });
        if (o.outcome === "pending" && o.requestId) {
          // nobody plays Bob: his agent withdraws the request, so his queue never fills up
          const w = await cancelHeld(net, vault, keys.bobAgent, BigInt(o.requestId));
          steps.push({ ...w, label: `Demo upkeep: Bob's agent withdraws request #${o.requestId}` });
        }
        return NextResponse.json({ step, steps, payee, record: await recordOf(net, sentinel, payee) });
      }

      default:
        return fail("Unknown step.");
    }
  } catch (e) {
    console.error("[shared]", step, e);
    return fail(`The transaction failed: ${revertName(e)}`, 502);
  }
}

export type SharedResponse = { step: string; steps: Step[]; payee?: Hex; decision?: "flag" | "approve"; record?: PayeeRecord; error?: string };
