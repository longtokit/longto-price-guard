import { getService } from "../../../../../lib/service";
import { handleV1 } from "../../../../../lib/service/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Ctx = { params: Promise<{ path: string[] }> };

/** Hosted API v1. Routes live in lib/service/http.ts; the contract is public/openapi.stellar.json. */
const handler = async (req: Request, { params }: Ctx) => handleV1(req, (await params).path, () => getService().service);

export { handler as GET, handler as POST, handler as DELETE };
