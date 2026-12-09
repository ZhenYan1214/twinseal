import { NextResponse } from "next/server";
import { defaultNetwork, networkByChainId } from "@/lib/env";
import { twinSealOn } from "@/lib/twinseal";
import { vaultLog } from "@/lib/vaultLog.server";
import { clientIp, limited } from "@/lib/ratelimit.server";

/**
 * GET /api/log?chainId=…&after=… — the vault's events, from a log the server keeps (see vaultLog.server.ts).
 * `after` is the last block the caller already has: only logs in later blocks come back, so a page that
 * refreshes every 20 s downloads only what is new. `head` is the last block the answer covers; `partial` means
 * the server is still catching up with the chain, so ask again (with `after=head`) for the rest.
 */
export const runtime = "nodejs";
export const maxDuration = 60;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function GET(req: Request) {
  if (limited(`log:${clientIp(req)}`, 120)) return fail("Too many requests. Wait a minute.", 429);
  const params = new URL(req.url).searchParams;
  const chainId = params.get("chainId");
  const net = chainId ? networkByChainId(Number(chainId)) : defaultNetwork;
  const d = net && twinSealOn(net.key);
  if (!net || !d) return fail("TwinSeal isn't deployed on this network.", 404);
  const after = params.get("after");
  if (after !== null && !/^\d+$/.test(after)) return fail("`after` must be a block number.", 400);

  try {
    const { head, logs, partial } = await vaultLog(net, d.vault, d.deployBlock);
    const since = after === null ? -1n : BigInt(after);
    // a caller ahead of the server (the chain restarted, or another instance answered before) gets everything
    const fresh = since > head ? logs : logs.filter((l) => BigInt(l.blockNumber) > since);
    return NextResponse.json(
      { head: head.toString(), full: after === null || since > head, partial: Boolean(partial), logs: fresh },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (e) {
    console.error("[log]", e);
    return fail("Couldn't read the chain right now.", 502);
  }
}
