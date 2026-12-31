/**
 * Best-effort limit for endpoints that need no API key. Counts live in this process, so on
 * serverless hosting each instance counts by itself: it slows abuse down, it does not stop it.
 */
const hits = new Map<string, number>();
let minute = 0;

/** Returns the seconds to wait, or 0 when the call may go on. */
export function ipLimit(req: Request, group: string, perMinute: number, now = Date.now()): number {
  const m = Math.floor(now / 60_000);
  if (m !== minute) {
    minute = m;
    hits.clear();
  }
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const key = `${group}:${ip}`;
  const n = (hits.get(key) ?? 0) + 1;
  hits.set(key, n);
  return n > perMinute ? 60 - (Math.floor(now / 1000) % 60) : 0;
}
