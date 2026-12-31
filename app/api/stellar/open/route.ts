import { NextResponse } from "next/server";
import { ipLimit } from "../../../../lib/ip-limit";
import { loadDeployment } from "../../../../lib/config";
import { demoSigner, openPosition } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

/** POST /api/stellar/open {collateral} — GuardedVault.open() for the demo account. */
export async function POST(req: Request) {
  if (ipLimit(req, "demo", 10)) return NextResponse.json({ error: "Too many calls, wait a minute", reason: "Too many calls, wait a minute" }, { status: 429 });
  const d = loadDeployment();
  if (!d) return NextResponse.json({ error: "Not deployed" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { collateral?: number };
  const collateral = Number(body.collateral);
  if (!Number.isFinite(collateral) || collateral <= 0 || collateral > 1_000_000) {
    return NextResponse.json({ error: "collateral must be between 0 and 1,000,000" }, { status: 400 });
  }
  try {
    return NextResponse.json(await openPosition(d, demoSigner(), collateral));
  } catch (e) {
    return NextResponse.json({ ok: false, reason: (e as Error).message }, { status: 500 });
  }
}
