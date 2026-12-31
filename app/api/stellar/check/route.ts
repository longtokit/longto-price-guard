import { NextResponse } from "next/server";
import { loadDeployment } from "../../../../lib/config";
import { getChainlinkPrice, getReflectorPrice, getReport } from "../../../../lib/guard";

export const dynamic = "force-dynamic";

/** GET /api/stellar/check — the guard's live report. Free, read-only; agents can poll it. */
export async function GET() {
  const d = loadDeployment();
  if (!d) return NextResponse.json({ deployed: false }, { status: 503 });
  try {
    const [report, live, reflector, chainlink] = await Promise.all([
      getReport(d),
      d.live ? getReport(d, d.live.feed).catch(() => null) : null,
      getReflectorPrice(d),
      getChainlinkPrice(d),
    ]);
    return NextResponse.json({ deployed: true, deployment: d, report, live, reflector, chainlink });
  } catch (e) {
    return NextResponse.json({ deployed: true, deployment: d, error: (e as Error).message }, { status: 502 });
  }
}
