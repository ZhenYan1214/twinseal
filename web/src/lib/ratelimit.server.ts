// Server only. In-memory limits: fine for `next start` on one server. On a serverless host each instance keeps its
// own counts, so they reset when an instance starts; they slow abuse down, they are not a hard cap.
const hits = new Map<string, number[]>();

/** True when this bucket already had `max` hits in the last `windowMs`. Only allowed hits count, so a visitor who
 *  keeps pressing while limited is let in again once the window has passed. */
export function limited(bucket: string, max: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const recent = (hits.get(bucket) ?? []).filter((t) => now - t < windowMs);
  const over = recent.length >= max;
  if (!over) recent.push(now);
  hits.set(bucket, recent);
  if (hits.size > 10_000) for (const [k, times] of hits) if (times.every((t) => now - t >= windowMs)) hits.delete(k);
  return over;
}

const daily = new Map<string, { day: string; n: number }>();
/** Counts one use of a daily budget; true when it is spent. */
export function overDaily(name: string, max: number): boolean {
  const today = new Date().toISOString().slice(0, 10);
  const d = daily.get(name);
  if (!d || d.day !== today) {
    daily.set(name, { day: today, n: 1 });
    return false;
  }
  d.n++;
  return d.n > max;
}

/** The caller's IP. Without TRUSTED_IP_HEADER, the last X-Forwarded-For entry: that is the one your own proxy
 *  appended, while the entries before it come from the client and can be forged. */
export function clientIp(req: Request): string {
  const trusted = process.env.TRUSTED_IP_HEADER?.trim().toLowerCase();
  if (trusted) return req.headers.get(trusted)?.split(",")[0]?.trim() || "unknown";
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",").at(-1)?.trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
