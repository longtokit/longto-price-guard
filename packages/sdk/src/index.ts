/** Price Guard SDK. Works in Node 20+, Deno, Bun, workers and browsers (fetch + Web Crypto only). */

export interface GuardedPrice {
  feed: string;
  /** Integer string scaled by 10^decimals. Use this for money. */
  price: string;
  decimals: number;
  /** For display only. */
  priceFloat: number;
  sourcesUsed: number;
  oldestReadingAt: number;
  checkedAt: number;
}

export interface Reading {
  oracle: string;
  label: string;
  status: "OK" | "STALE" | "MISSING" | "INVALID" | "OUTLIER";
  price: number | null;
  timestamp: number | null;
  ageSecs: number | null;
  deviationBps: number | null;
}

export interface GuardReport {
  feed: string;
  status: "OK" | "NOT_ENOUGH_FRESH_SOURCES" | "DIVERGENCE";
  median: number | null;
  medianRaw: string | null;
  freshCount: number;
  minSources: number;
  checkedAt: number;
  readings: Reading[];
}

export interface Incident {
  id: number;
  feed: string;
  status: GuardReport["status"];
  previous: GuardReport["status"] | null;
  median: string | null;
  at: number;
}

export interface Plan {
  id: number;
  slug: string;
  name: string;
  price: number;
  keys: number;
  callsPerMonth: number;
  callsPerMinute: number;
  webhooks: number;
  incidentDays: number;
}

export interface AccountInfo {
  account: string;
  plan: Plan;
  expiresAt: number | null;
  usage: {
    month: string;
    /** Every call that counts toward the limit. */
    calls: number;
    /** Calls that returned data. */
    succeeded: number;
    /** Price calls that the guard refused (409). */
    refused: number;
    limit: number;
    /** When the count starts again (Unix seconds). */
    resetAt: number;
  };
}

/** The monthly limit, shared by all keys of the account. */
export interface Quota { limit: number; remaining: number; resetAt: number }

export interface ApiKey { id: string; name: string; prefix: string; created_at: number }
export interface Webhook { id: string; url: string; created_at: number }
export interface Checkout {
  xdr: string;
  contract: string;
  token: string;
  plan: string;
  periods: number;
  total: number;
  /** True when `account` is on another active plan: the payer's signature alone is then not enough. */
  needsAccountSignature: boolean;
}
export interface WebhookEvent { type: "stellar.guard.status_changed"; data: Incident }

export class StellarPriceGuardError extends Error {
  override name = "StellarPriceGuardError";
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** The guard looked at the oracles and refused. Do not fall back to another price. */
export class UnsafePriceError extends StellarPriceGuardError {
  override name = "UnsafePriceError";
}

/** The hosted service. */
export const DEFAULT_BASE_URL = "https://stellar.longtokit.xyz";

export interface ClientOptions {
  /** Default: the hosted service. Use http://localhost:3000 for a local server. */
  baseUrl?: string;
  /** Per-attempt timeout, default 10 s. */
  timeoutMs?: number;
  /** Extra attempts for reads after a network error, 502, 503 or 504. Default 2. */
  retries?: number;
  fetch?: typeof fetch;
}

class Http {
  /** From the last answer to a call with an API key. */
  quota: Quota | null = null;

  constructor(private readonly o: ClientOptions, private readonly token?: string) {}

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const send = this.o.fetch ?? fetch;
    const attempts = method === "GET" ? (this.o.retries ?? 2) + 1 : 1;
    let last: unknown;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 200 * 2 ** i));
      let res: Response;
      try {
        res = await send(`${(this.o.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "")}/api/v1/stellar/${path}`, {
          method,
          headers: {
            ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
            ...(body === undefined ? {} : { "content-type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(this.o.timeoutMs ?? 10_000),
        });
      } catch (e) {
        last = new StellarPriceGuardError(`Network error: ${(e as Error).message}`, 0, "NETWORK");
        continue;
      }
      const [limit, remaining, resetAt] = ["limit", "remaining", "reset"].map((h) => Number(res.headers.get(`x-quota-${h}`) ?? NaN));
      if (Number.isFinite(limit + remaining + resetAt)) this.quota = { limit, remaining, resetAt };
      const data = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
      if (res.ok && data) return data as T;
      const { code = "HTTP_ERROR", message = `HTTP ${res.status}`, ...details } = data?.error ?? {};
      const Kind = res.status === 409 ? UnsafePriceError : StellarPriceGuardError;
      last = new Kind(message, res.status, code, details);
      if (![502, 503, 504].includes(res.status)) break;
    }
    throw last;
  }
}

/** Reads guarded prices with an API key. */
export class StellarPriceGuard {
  private http: Http;
  constructor(o: ClientOptions & { apiKey: string }) {
    this.http = new Http(o, o.apiKey);
  }

  /** Calls left this month, as of the last answer. `null` before the first one. Costs no call. */
  get quota(): Quota | null {
    return this.http.quota;
  }

  /** The safe price. Throws `UnsafePriceError` when oracles are stale or disagree. */
  getPrice(feed: string) {
    return this.http.call<GuardedPrice>("GET", `price/${encodeURIComponent(feed)}`);
  }

  /** Full per-oracle report. Does not throw on an unsafe price: read `status`. */
  check(feed: string) {
    return this.http.call<GuardReport>("GET", `check/${encodeURIComponent(feed)}`);
  }

  async incidents() {
    return (await this.http.call<{ incidents: Incident[] }>("GET", "incidents")).incidents;
  }
}

/** Signs the login text (SEP-53) and returns the signature as base64. */
export type SignMessage = (message: string) => Promise<string> | string;

/** Plans, feeds and checkout; needs no login. */
export class StellarPriceGuardBilling {
  private http: Http;
  constructor(o: ClientOptions = {}) {
    this.http = new Http(o);
  }

  async plans() {
    return (await this.http.call<{ plans: Plan[] }>("GET", "plans")).plans;
  }

  async feeds() {
    return (await this.http.call<{ feeds: { feed: string; live: boolean }[] }>("GET", "feeds")).feeds;
  }

  /** Unsigned transaction: sign it with the payer's wallet, then submit it to Stellar. */
  checkout(r: { payer: string; account?: string; plan: string; periods?: number }) {
    return this.http.call<Checkout>("POST", "checkout", r);
  }
}

/** Manages an account's keys and webhooks after logging in with its Stellar key. */
export class StellarPriceGuardAccount {
  private constructor(private readonly http: Http) {}

  static async login(o: ClientOptions & { account: string; signMessage: SignMessage }) {
    const anon = new Http(o);
    const { message } = await anon.call<{ message: string }>("POST", "auth/challenge", { account: o.account });
    const signature = await o.signMessage(message);
    const { token } = await anon.call<{ token: string }>("POST", "auth/login", { account: o.account, message, signature });
    return new StellarPriceGuardAccount(new Http(o, token));
  }

  info() {
    return this.http.call<AccountInfo>("GET", "account");
  }
  async keys() {
    return (await this.http.call<{ keys: ApiKey[] }>("GET", "keys")).keys;
  }
  /** `key` is returned once and cannot be read again. */
  createKey(name: string) {
    return this.http.call<ApiKey & { key: string }>("POST", "keys", { name });
  }
  revokeKey(id: string) {
    return this.http.call<{ ok: true }>("DELETE", `keys/${encodeURIComponent(id)}`);
  }
  async webhooks() {
    return (await this.http.call<{ webhooks: Webhook[] }>("GET", "webhooks")).webhooks;
  }
  /** `secret` is returned once; pass it to `verifyWebhook`. */
  createWebhook(url: string) {
    return this.http.call<Webhook & { secret: string }>("POST", "webhooks", { url });
  }
  deleteWebhook(id: string) {
    return this.http.call<{ ok: true }>("DELETE", `webhooks/${encodeURIComponent(id)}`);
  }
}

/** Checks the `x-price-guard-signature` header against the raw body and returns the event. */
export async function verifyWebhook(rawBody: string, header: string, secret: string, toleranceSecs = 300): Promise<WebhookEvent> {
  const bad = () => new StellarPriceGuardError("Webhook signature is not valid", 0, "BAD_SIGNATURE");
  const m = header.match(/^t=(\d+),v1=([0-9a-f]{64})$/);
  if (!m || Math.abs(Date.now() / 1000 - Number(m[1])) > toleranceSecs) throw bad();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const sig = Uint8Array.from(m[2].match(/../g)!, (h) => parseInt(h, 16));
  if (!(await crypto.subtle.verify("HMAC", key, sig, enc.encode(`${m[1]}.${rawBody}`)))) throw bad();
  return JSON.parse(rawBody) as WebhookEvent;
}
