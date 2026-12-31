import { NextResponse } from "next/server";
import { ipLimit } from "../../../../lib/ip-limit";
import { loadDeployment } from "../../../../lib/config";
import { demoSigner, setScenario, type Scenario } from "../../../../lib/guard";

export const dynamic = "force-dynamic";
const ALLOWED: Scenario[] = ["healthy", "stale", "manipulated"];

/** POST /api/stellar/scenario {scenario} — moves the two mock oracles (testnet demo account signs). */
export async function POST(req: Request) {
  if (ipLimit(req, "demo", 10)) return NextResponse.json({ error: "Too many calls, wait a minute", reason: "Too many calls, wait a minute" }, { status: 429 });
  const d = loadDeployment();
  if (!d) return NextResponse.json({ error: "Not deployed" }, { status: 503 });
  const body = (await req.json().catch(() => ({}))) as { scenario?: Scenario };
  if (!body.scenario || !ALLOWED.includes(body.scenario)) {
    return NextResponse.json({ error: `scenario must be one of ${ALLOWED.join(", ")}` }, { status: 400 });
  }
  try {
    return NextResponse.json(await setScenario(d, demoSigner(), body.scenario));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
