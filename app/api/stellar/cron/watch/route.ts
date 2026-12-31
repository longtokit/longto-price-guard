import { createHash, timingSafeEqual } from "node:crypto";
import { getService } from "../../../../../lib/service";
import { tickAll } from "../../../../../lib/service/watcher";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const digest = (s: string) => createHash("sha256").update(s).digest();

/**
 * GET /api/stellar/cron/watch — one watcher check, for hosting without background processes.
 * Call it every minute from a scheduler with `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: "CRON_SECRET is not set" }, { status: 503 });
  if (!timingSafeEqual(digest(req.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const { service, store } = getService();
    const feeds = await tickAll(service, store);
    return Response.json({ feeds }, { status: feeds.every((f) => "error" in f) ? 503 : 200 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
