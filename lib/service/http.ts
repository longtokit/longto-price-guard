import { ipLimit } from "../ip-limit";
import { ApiError } from "./errors";
import { PLANS, type Plan } from "./plans";
import type { PriceGuardService, Quota } from "./service";

type Body = Record<string, unknown>;

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });

function bearer(req: Request): string {
  const m = req.headers.get("authorization")?.match(/^Bearer (\S+)$/);
  if (!m) throw new ApiError(401, "AUTH_REQUIRED", "Send `Authorization: Bearer <token>`");
  return m[1];
}

async function readBody(req: Request): Promise<Body> {
  const text = await req.text();
  if (text.length > 10_000) throw new ApiError(413, "TOO_LARGE", "Body is too large");
  try {
    const b = JSON.parse(text);
    if (b && typeof b === "object" && !Array.isArray(b)) return b;
  } catch {
    // falls through
  }
  throw new ApiError(400, "BAD_REQUEST", "Body must be a JSON object");
}

function str(b: Body, k: string): string {
  const v = b[k];
  if (typeof v !== "string") throw new ApiError(400, "BAD_REQUEST", `${k} must be a string`);
  return v;
}

/** Every /api/v1/stellar route. Plain Request -> Response, so it is tested without Next.js. */
export async function handleV1(req: Request, path: string[], svc: PriceGuardService | (() => PriceGuardService)): Promise<Response> {
  try {
    return await route(req, path, typeof svc === "function" ? svc() : svc);
  } catch (e) {
    if (e instanceof ApiError) return failure(e);
    console.error(e);
    return json({ error: { code: "INTERNAL", message: "Unexpected error" } }, 500);
  }
}

function failure(e: ApiError, headers: Record<string, string> = {}): Response {
  const { retryAfter, limit, resetAt } = e.details;
  return json({ error: { code: e.code, message: e.message, ...e.details } }, e.status, {
    ...headers,
    ...(retryAfter ? { "retry-after": String(retryAfter) } : {}),
    ...(e.code === "QUOTA_EXCEEDED" ? quotaHeaders({ limit: Number(limit), remaining: 0, resetAt: Number(resetAt) }) : {}),
  });
}

const quotaHeaders = (q: Quota) => ({
  "x-quota-limit": String(q.limit),
  "x-quota-remaining": String(q.remaining),
  "x-quota-reset": String(q.resetAt),
});

/** A call with an API key: checks the quota, answers, and notes whether it succeeded or was refused. */
async function metered(req: Request, svc: PriceGuardService, answer: (plan: Plan) => Promise<unknown>): Promise<Response> {
  const { account, plan, quota } = await svc.authorize(bearer(req));
  try {
    const data = await answer(plan);
    await svc.record(account, "ok");
    return json(data, 200, quotaHeaders(quota));
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    if (e.status === 409) await svc.record(account, "refused");
    return failure(e, quotaHeaders(quota)); // this call counted too
  }
}

/** Limits calls that need no API key. */
function limitAnonymous(req: Request) {
  const wait = ipLimit(req, "v1", 30);
  if (wait) throw new ApiError(429, "RATE_LIMITED", "Too many calls from this address", { retryAfter: wait });
}

async function route(req: Request, [resource, id, ...rest]: string[], svc: PriceGuardService): Promise<Response> {
  if (rest.length === 0) {
    switch (`${req.method} ${resource}${id === undefined ? "" : "/:id"}`) {
      // public
      case "GET plans":
        return json({ plans: PLANS });
      case "GET feeds":
        return json({ feeds: svc.feeds() });
      case "POST checkout": {
        limitAnonymous(req);
        const b = await readBody(req);
        return json(
          await svc.checkout({
            payer: str(b, "payer"),
            account: b.account === undefined ? undefined : str(b, "account"),
            plan: str(b, "plan"),
            periods: b.periods as number | undefined,
          }),
        );
      }
      case "POST auth/:id": {
        limitAnonymous(req);
        const b = await readBody(req);
        if (id === "challenge") return json(await svc.challenge(str(b, "account")));
        if (id === "login") return json(await svc.login(str(b, "account"), str(b, "message"), str(b, "signature")));
        break;
      }

      // account management: session token
      case "GET account":
        return json(await svc.account(await svc.session(bearer(req))));
      case "GET keys":
        return json({ keys: await svc.listKeys(await svc.session(bearer(req))) });
      case "POST keys": {
        const account = await svc.session(bearer(req));
        return json(await svc.createKey(account, str(await readBody(req), "name")), 201);
      }
      case "DELETE keys/:id":
        await svc.revokeKey(await svc.session(bearer(req)), id);
        return json({ ok: true });
      case "GET webhooks":
        return json({ webhooks: await svc.listWebhooks(await svc.session(bearer(req))) });
      case "POST webhooks": {
        const account = await svc.session(bearer(req));
        return json(await svc.createWebhook(account, str(await readBody(req), "url")), 201);
      }
      case "DELETE webhooks/:id":
        await svc.deleteWebhook(await svc.session(bearer(req)), id);
        return json({ ok: true });

      // product: API key, metered
      case "GET price/:id":
        return metered(req, svc, () => svc.price(id));
      case "GET check/:id":
        return metered(req, svc, () => svc.check(id));
      case "GET incidents":
        return metered(req, svc, async (plan) => ({ incidents: await svc.incidents(plan) }));
    }
  }
  throw new ApiError(404, "NOT_FOUND", "No such endpoint, see /openapi.stellar.json");
}
