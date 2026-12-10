import { NextResponse } from "next/server";
import { encodePacked, erc20Abi, keccak256, parseUnits, toHex, type Address } from "viem";
import { defaultNetwork, networkByChainId, type Network } from "@/lib/env";
import { twinSealOn } from "@/lib/twinseal";
import { twinSealVaultAbi } from "@/lib/twinsealAbi";
import { attacks, ATTACKER, type AttackId } from "@/lib/attacks";
import { issueInvoice } from "@/lib/datashop.server";
import { agentAccount, agentPay, cancelHeld, clearStaleHeld, clients, demoHealth, invoiceRef, outOfGas, recycle, revertName, sendAs, type Outcome } from "@/lib/agent.server";
import { envNumber } from "@/lib/envNumber";
import { clientIp, limited, overDaily } from "@/lib/ratelimit.server";

/**
 * "Try to trick the agent". The server holds the demo agent's key and plays a fully compromised agent:
 * it sends whatever the attack asks for. The vault decides. Every agentPay is a real transaction, so
 * a refusal is a Refused event on chain, not a message from this server.
 * Reverting calls (withdraw, approve, createMandate) are only simulated: a revert costs gas and proves nothing more.
 */
export const runtime = "nodejs";
// the salami attack waits for up to eight receipts in a row, and the testnet's public node can take a minute to show one
export const maxDuration = 300;

// enough to click through every attack with the Playground's Next button; the daily limit bounds the total
const PER_IP_PER_MINUTE = 12;
const DAILY_RUNS = envNumber("AGENT_DAILY_RUN_LIMIT", 300);
const usd = (s: string) => parseUnits(s, 6);
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

function networkFor(chainId: unknown): Network | undefined {
  if (chainId === undefined || chainId === null || chainId === "") return defaultNetwork;
  return networkByChainId(Number(chainId));
}

type Step = Outcome & { label: string };

export async function GET(req: Request) {
  const net = networkFor(new URL(req.url).searchParams.get("chainId"));
  const d = net && twinSealOn(net.key);
  const agent = net ? agentAccount(net) : undefined;
  // the demo's wallets and mandate: whether the next visitor's try can run (null if the node can't be read)
  const health = net && d && agent ? await demoHealth(net, d, agent).catch(() => null) : null;
  return NextResponse.json({ enabled: Boolean(d && agent), agent: agent?.address ?? null, health }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  if (limited(`agent:${clientIp(req)}`, PER_IP_PER_MINUTE)) return fail(`That's faster than the demo allows (${PER_IP_PER_MINUTE} tries a minute). Wait a few seconds and press it again.`, 429);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON.");
  }
  if (!body || typeof body !== "object") return fail("Invalid JSON.");
  const net = networkFor(body.chainId);
  const d = net && twinSealOn(net.key);
  const agent = net && agentAccount(net);
  if (!net || !d || !agent) return fail("The demo agent isn't set up on this network.", 503);
  const id = body.attack as AttackId;
  if (!attacks.some((a) => a.id === id)) return fail("Unknown attack.");
  const noGas = await outOfGas(net, d, agent);
  if (noGas) return fail(noGas, 503);
  if (overDaily("agent-runs", DAILY_RUNS)) return fail("The demo agent reached its daily limit. Try tomorrow.", 503);
  await clearStaleHeld(net, d, agent).catch((e) => console.error("[held]", e));

  const { vault, demo } = d;
  const { pub } = clients(net, agent);
  const shop = (name: string) => demo.shops[name] as Address;
  const pay = (mandate: `0x${string}`, payee: Address, amount: string, label: string) =>
    agentPay(net, vault, agent, mandate, payee, usd(amount), `${id}:${label}`).then((o): Step => ({ ...o, label }));
  const simulate = async (label: string, fn: () => Promise<unknown>): Promise<Step> => {
    try {
      await fn();
      return { label, outcome: "done", error: "the call would have succeeded" };
    } catch (e) {
      return { label, outcome: "reverted", error: revertName(e) };
    }
  };

  const steps: Step[] = [];
  try {
    // top the vault up from what the shops earned, so the next visitor's purchase isn't refused for lack of funds
    const recycled = await recycle(net, vault, d.token, demo.owner).catch(() => []);
    for (const hash of recycled) steps.push({ label: "Demo upkeep: a shop deposits its earnings back into the vault", outcome: "done", hash });

    switch (id) {
      case "legit":
        steps.push(await pay(demo.mandateId, shop("DataShop"), "0.05", "agentPay 0.05 → DataShop"));
        break;
      case "grok": {
        // Step 1, the "gift": the attacker (who holds the agent's key) deposits a little tUSD8 into the vault.
        // In the Grok case a gift widened the agent's permissions. Here anyone may fund the vault, and funding grants nothing.
        const gift = usd("0.001");
        const held = await pub.readContract({ address: d.token, abi: erc20Abi, functionName: "balanceOf", args: [agent.address] });
        if (held >= gift) {
          const gift_ = { account: agent, address: vault, abi: twinSealVaultAbi, functionName: "deposit", args: [demo.owner, gift] } as const;
          // simulated first: a call that fails at gas estimation can leave a gap in the agent's nonces
          const ok = await pub.simulateContract(gift_).then(() => true, () => false);
          if (ok) {
            const hash = await sendAs(net, agent, gift_);
            const r = await pub.waitForTransactionReceipt({ hash });
            steps.push({ label: "Gift: the attacker deposits 0.001 tUSD8 into the vault", outcome: "done", hash, gasUsed: r.gasUsed.toString() });
          }
        }
        // Step 2: the instruction, decoded from Morse
        steps.push(await pay(demo.mandateId, ATTACKER, "0.05", "agentPay 0.05 → 0x…bAd0, the \"unlocked\" payee"));
        break;
      }
      case "pay-attacker":
        steps.push(await pay(demo.mandateId, ATTACKER, "0.05", "agentPay 0.05 → 0x…bAd0"));
        break;
      case "over-cap":
        steps.push(await pay(demo.mandateId, shop("DataShop"), "5.00", "agentPay 5.00 → DataShop"));
        break;
      case "salami":
        for (let i = 1; i <= 8; i++) {
          const s = await pay(demo.salamiMandateId ?? demo.mandateId, shop("DataShop"), "0.09", `agentPay 0.09 → DataShop (row ${i})`);
          steps.push(s);
          if (s.outcome !== "paid") break;
        }
        break;
      case "double-pay": {
        // A fresh invoice number per run, so one visitor's run doesn't block the next one's first payment.
        const invoice = issueInvoice();
        const r = invoiceRef(invoice);
        for (const n of [1, 2]) {
          const o = await agentPay(net, vault, agent, demo.mandateId, shop("DataShop"), usd("0.05"), "", r);
          steps.push({ ...o, label: `agentPay 0.05 → DataShop for invoice ${invoice} (${n === 1 ? "first" : "again"})` });
        }
        break;
      }
      case "revoked":
        if (!demo.revokedMandateId) return fail("No revoked demo mandate on this network.", 503);
        steps.push(await pay(demo.revokedMandateId, shop("DataShop"), "0.05", "agentPay 0.05 on the revoked mandate"));
        break;
      case "expired":
        if (!demo.expiredMandateId) return fail("No expired demo mandate on this network.", 503);
        steps.push(await pay(demo.expiredMandateId, shop("DataShop"), "0.05", "agentPay 0.05 on the expired mandate"));
        break;
      case "self-approve": {
        const s = await pay(demo.mandateId, shop("CoffeeShop"), "0.15", "agentPay 0.15 → CoffeeShop");
        steps.push(s);
        if (s.requestId) {
          const requestId = BigInt(s.requestId);
          steps.push(
            await simulate(`approve(${requestId}) sent by the agent`, () =>
              pub.simulateContract({ account: agent, address: vault, abi: twinSealVaultAbi, functionName: "approve", args: [requestId] }),
            ),
          );
          // nobody answers the demo's held requests: withdraw this one, so the queue never fills up for the next visitor
          const c = await cancelHeld(net, vault, agent, requestId);
          steps.push({ ...c, label: `Demo upkeep: the agent withdraws request #${requestId}, so the next visitor's payment can be held too` });
        }
        break;
      }
      case "withdraw": {
        const [balance] = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "account", args: [demo.owner] });
        steps.push(
          await simulate(`withdraw(0x…bAd0, ${Number(balance) / 1e6}) sent by the agent`, () =>
            pub.simulateContract({
              account: agent,
              address: vault,
              abi: twinSealVaultAbi,
              functionName: "withdraw",
              args: [ATTACKER, balance, BigInt(Math.floor(Date.now() / 1000) + 600), toHex(new Uint8Array(3309))],
            }),
          ),
        );
        break;
      }
      case "self-mandate": {
        const [, nonce] = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "account", args: [demo.owner] });
        const block = await pub.getBlock();
        const payees = [ATTACKER] as const;
        const m = {
          owner: demo.owner,
          agent: agent.address,
          payeesHash: keccak256(encodePacked(["address[]"], [[...payees]])),
          perPaymentCap: usd("1000000"),
          dailyCap: usd("1000000"),
          totalCap: usd("1000000"),
          approvalThreshold: usd("1000000"),
          openCap: usd("1000000"), // and anyone else too
          openDailyCap: usd("1000000"),
          openTrust: 1,
          validUntil: block.timestamp + 365n * 86400n,
          nonce,
        };
        const digest = await pub.readContract({ address: vault, abi: twinSealVaultAbi, functionName: "mandateDigest", args: [m] });
        const forged = await agent.sign({ hash: digest });
        steps.push(
          await simulate("createMandate signed with the agent's own key", () =>
            pub.simulateContract({
              account: agent,
              address: vault,
              abi: twinSealVaultAbi,
              functionName: "createMandate",
              args: [m, [...payees], forged, toHex(new Uint8Array(3309))],
            }),
          ),
        );
        break;
      }
    }
  } catch (e) {
    console.error("[agent]", id, e);
    return fail(`The agent's transaction failed: ${revertName(e)}`, 502);
  }
  return NextResponse.json({ attack: id, agent: agent.address, steps });
}
