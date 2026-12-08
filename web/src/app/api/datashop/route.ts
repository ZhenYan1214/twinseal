import { NextResponse } from "next/server";
import { defaultNetwork, networkByChainId } from "@/lib/env";
import { twinSealOn } from "@/lib/twinseal";
import { paymentRequired, redeem } from "@/lib/datashop.server";
import { clientIp, limited } from "@/lib/ratelimit.server";

/** GET /api/datashop?chainId=…            → 402 with what to pay
 *  GET /api/datashop?chainId=…&tx=0x…[&invoice=DS-…] → the data, once per payment and once per invoice */
export const runtime = "nodejs";

export async function GET(req: Request) {
  if (limited(`datashop:${clientIp(req)}`, 20)) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  const q = new URL(req.url).searchParams;
  const net = q.get("chainId") ? networkByChainId(Number(q.get("chainId"))) : defaultNetwork;
  const d = net && twinSealOn(net.key);
  if (!net || !d) return NextResponse.json({ error: "DataShop isn't set up on this network." }, { status: 503 });
  const tx = q.get("tx");
  if (!tx) return NextResponse.json(paymentRequired(d), { status: 402 });
  const invoice = q.get("invoice")?.slice(0, 64) || undefined;
  const v = await redeem(net, d, tx, invoice);
  return v.ok ? NextResponse.json({ data: v.data }) : NextResponse.json({ ...paymentRequired(d), error: v.error }, { status: v.status });
}
