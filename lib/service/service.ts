import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import type { Report } from "../guard";
import type { Chain } from "./chain";
import { ApiError } from "./errors";
import { FREE, planById, planBySlug, type Plan } from "./plans";
import type { Store } from "./store";
import { assertPublicHttps } from "./webhooks";

const LOGIN_TTL = 300;
const SESSION_TTL = 3600;
const SUBSCRIPTION_CACHE = 30;
const REPORT_CACHE = 2;
const DAY = 86_400;

export interface Entitlement {
  plan: Plan;
  expiresAt: number | null;
}

/** The monthly limit after this call. `resetAt`: the first second of the next month (UTC). */
export interface Quota { limit: number; remaining: number; resetAt: number }

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function sameText(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The hosted product: wallet login, API keys, quotas and guarded prices.
 * What an account may do comes from the on-chain subscription, never from a local flag.
 */
export class PriceGuardService {
  private secret: Promise<string> | null = null;
  private subs = new Map<string, { at: number; value: Entitlement }>();
  private reports = new Map<string, { at: number; value: Promise<Report> }>();

  constructor(
    private readonly store: Store,
    private readonly chain: Chain,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  // ---------- login (SEP-53 signed message) ----------

  private async mac(kind: string, text: string) {
    this.secret ??= this.store.serverSecret().catch((e) => {
      this.secret = null; // try again on the next call
      throw e;
    });
    return createHmac("sha256", await this.secret).update(`${kind}\n${text}`).digest("hex");
  }

  /** A message for the account to sign. Nothing is stored until it comes back signed. */
  async challenge(account: string) {
    requireAccount(account);
    const expiresAt = this.now() + LOGIN_TTL;
    const body = `Stellar Price Guard login (testnet)\nAccount: ${account}\nExpires: ${expiresAt}\nNonce: ${randomBytes(16).toString("hex")}`;
    return { message: `${body}\nCheck: ${await this.mac("login", body)}`, expiresAt };
  }

  async login(account: string, message: string, signature: string) {
    requireAccount(account);
    const m = message.match(/^(Stellar Price Guard login \(testnet\)\nAccount: (\w+)\nExpires: (\d+)\nNonce: \w+)\nCheck: (\w+)$/);
    const denied = () => new ApiError(401, "LOGIN_FAILED", "The login message is invalid, expired or already used");
    if (!m || m[2] !== account || !sameText(m[4], await this.mac("login", m[1])) || Number(m[3]) < this.now()) throw denied();
    let ok = false;
    try {
      ok = Keypair.fromPublicKey(account).verifyMessage(message, Buffer.from(signature, "base64"));
    } catch {
      // malformed signature
    }
    if (!ok || !(await this.store.useLogin(m[4], Number(m[3]), this.now()))) throw denied();
    const expiresAt = this.now() + SESSION_TTL;
    const body = `${account}.${expiresAt}`;
    return { token: `${body}.${await this.mac("session", body)}`, expiresAt };
  }

  /** Session token -> account. */
  async session(token: string): Promise<string> {
    const [account, exp, mac] = token.split(".");
    if (!mac || !sameText(mac, await this.mac("session", `${account}.${exp}`)) || Number(exp) < this.now()) {
      throw new ApiError(401, "SESSION_INVALID", "Log in again");
    }
    return account;
  }

  // ---------- entitlement ----------

  async entitlement(account: string): Promise<Entitlement> {
    const hit = this.subs.get(account);
    const now = this.now();
    // A cached paid plan never outlives its on-chain expiry.
    if (hit && now - hit.at < SUBSCRIPTION_CACHE && (hit.value.expiresAt === null || hit.value.expiresAt > now)) return hit.value;
    let sub;
    try {
      sub = await this.chain.subscription(account);
    } catch {
      throw new ApiError(503, "CHAIN_UNAVAILABLE", "Could not read the subscription from Stellar, try again");
    }
    const plan = sub && sub.expiresAt > now ? planById(sub.plan) : undefined;
    const value: Entitlement = plan ? { plan, expiresAt: sub!.expiresAt } : { plan: FREE, expiresAt: null };
    if (this.subs.size > 10_000) this.subs.clear();
    this.subs.set(account, { at: now, value });
    return value;
  }

  async account(account: string) {
    const e = await this.entitlement(account);
    const month = this.month();
    const [calls, succeeded, refused] = await Promise.all([
      this.store.used(account, month),
      this.store.used(account, `ok:${month}`),
      this.store.used(account, `refused:${month}`),
    ]);
    return {
      account,
      plan: e.plan,
      expiresAt: e.expiresAt,
      usage: {
        month,
        calls,
        succeeded,
        refused,
        limit: e.plan.callsPerMonth,
        resetAt: this.monthEnd(),
      },
    };
  }

  // ---------- API keys ----------

  async createKey(account: string, name: string) {
    const { plan } = await this.entitlement(account);
    const label = name.trim();
    if (!label || label.length > 60) throw new ApiError(400, "BAD_REQUEST", "name must be 1 to 60 characters");
    const key = `lpg_stellar_test_${randomBytes(24).toString("base64url")}`;
    const row = { id: `key_${randomBytes(8).toString("hex")}`, account, name: label, prefix: key.slice(0, 22), created_at: this.now() };
    if (!(await this.store.addKey({ ...row, hash: sha256(key) }, plan.keys))) {
      throw new ApiError(402, "KEY_LIMIT", `The ${plan.name} plan allows ${plan.keys} key(s)`, { limit: plan.keys });
    }
    return { ...row, key }; // the only time the full key is visible
  }

  listKeys(account: string) {
    return this.store.keys(account);
  }

  async revokeKey(account: string, id: string) {
    if (!(await this.store.deleteKey(account, id))) throw new ApiError(404, "NOT_FOUND", "No such key");
  }

  /** Checks an API key and counts one call against the account's quota. */
  async authorize(key: string): Promise<{ account: string; quota: Quota } & Entitlement> {
    const row = await this.store.findKey(sha256(key));
    if (!row) throw new ApiError(401, "INVALID_API_KEY", "Unknown or revoked API key");
    const e = await this.entitlement(row.account);
    // After a downgrade only the oldest keys keep working.
    if (row.rank >= e.plan.keys) throw new ApiError(402, "KEY_LIMIT", `This key is above the ${e.plan.name} plan's limit`);
    const now = this.now();
    const minute = Math.floor(now / 60);
    if (!(await this.store.consume(row.account, `minute:${minute}`, e.plan.callsPerMinute, now, now + 120))) {
      throw new ApiError(429, "RATE_LIMITED", "Too many calls this minute", { retryAfter: 60 - (now % 60) });
    }
    const limit = e.plan.callsPerMonth;
    const calls = await this.store.consume(row.account, this.month(), limit, now, now + 400 * DAY);
    if (!calls) throw new ApiError(429, "QUOTA_EXCEEDED", `Monthly quota of the ${e.plan.name} plan is used up`, { limit, resetAt: this.monthEnd() });
    return { account: row.account, ...e, quota: { limit, remaining: limit - calls, resetAt: this.monthEnd() } };
  }

  /** Counts how a call ended, for the account page. A failure here must not spoil the answer. */
  async record(account: string, outcome: "ok" | "refused") {
    const now = this.now();
    await this.store.consume(account, `${outcome}:${this.month()}`, Number.MAX_SAFE_INTEGER, now, now + 400 * DAY).catch((e) => console.error(e));
  }

  private monthEnd() {
    const d = new Date(this.now() * 1000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1) / 1000;
  }

  private month() {
    return new Date(this.now() * 1000).toISOString().slice(0, 7);
  }

  // ---------- product ----------

  feeds() {
    return this.chain.feeds();
  }

  private requireFeed(feed: string) {
    const known = this.feeds().map((f) => f.feed);
    if (!known.includes(feed)) throw new ApiError(404, "UNKNOWN_FEED", `Available feeds: ${known.join(", ")}`);
  }

  /** The guard's report, shared between callers for up to 2 seconds. */
  async check(feed: string): Promise<Report> {
    this.requireFeed(feed);
    const now = this.now();
    let current = this.reports.get(feed);
    if (!current || now - current.at >= REPORT_CACHE) {
      current = { at: now, value: this.chain.report(feed) };
      this.reports.set(feed, current);
    }
    try {
      return await current.value;
    } catch {
      if (this.reports.get(feed) === current) this.reports.delete(feed);
      throw new ApiError(503, "CHAIN_UNAVAILABLE", "Could not read the guard from Stellar, try again");
    }
  }

  /** The safe price, or 409 with the reason. There is never a price in an unsafe answer. */
  async price(feed: string) {
    const r = await this.check(feed);
    if (r.status !== "OK" || r.medianRaw === null) {
      throw new ApiError(409, r.status, "The guard rejected the price: do not trade on it", { feed, checkedAt: r.checkedAt });
    }
    const used = r.readings.filter((x) => x.status === "OK" && x.timestamp !== null);
    return {
      feed,
      price: r.medianRaw,
      decimals: 14,
      priceFloat: r.median,
      sourcesUsed: r.freshCount,
      oldestReadingAt: Math.min(...used.map((x) => x.timestamp!)),
      checkedAt: r.checkedAt,
    };
  }

  incidents(plan: Plan) {
    return this.store.incidents(this.now() - plan.incidentDays * DAY);
  }

  // ---------- webhooks ----------

  async createWebhook(account: string, url: string) {
    const { plan } = await this.entitlement(account);
    if (plan.webhooks === 0) throw new ApiError(402, "PLAN_REQUIRED", "Webhooks need the Developer plan or higher");
    await assertPublicHttps(url);
    const row = { id: `wh_${randomBytes(8).toString("hex")}`, account, url, secret: `whsec_${randomBytes(24).toString("base64url")}`, created_at: this.now() };
    if (!(await this.store.addHook(row, plan.webhooks))) {
      throw new ApiError(402, "WEBHOOK_LIMIT", `The ${plan.name} plan allows ${plan.webhooks} webhook(s)`);
    }
    return row;
  }

  async listWebhooks(account: string) {
    return (await this.store.hooks(account)).map(({ secret: _secret, ...h }) => h);
  }

  async deleteWebhook(account: string, id: string) {
    if (!(await this.store.deleteHook(account, id))) throw new ApiError(404, "NOT_FOUND", "No such webhook");
  }

  // ---------- billing ----------

  /** Unsigned `subscribe` transaction. The payer signs and submits it with their own wallet. */
  async checkout(r: { payer: string; account?: string; plan: string; periods?: number }) {
    const account = r.account ?? r.payer;
    requireAccount(r.payer);
    requireAccount(account);
    const plan = planBySlug(r.plan);
    if (!plan || plan.id === 0) throw new ApiError(400, "BAD_REQUEST", "plan must be developer, team or enterprise");
    const periods = r.periods ?? 1;
    if (!Number.isInteger(periods) || periods < 1 || periods > 12) throw new ApiError(400, "BAD_REQUEST", "periods must be 1 to 12");
    const total = plan.price * periods;
    // The contract also wants the account's authorisation when someone else moves it to another plan.
    const active = account === r.payer ? FREE : (await this.entitlement(account)).plan;
    const needsAccountSignature = active.id !== FREE.id && active.id !== plan.id;
    try {
      return {
        ...(await this.chain.checkout({ payer: r.payer, account, plan: plan.id, periods, total })),
        plan: plan.slug, periods, total, needsAccountSignature,
      };
    } catch (e) {
      if (e instanceof ApiError) throw e;
      throw new ApiError(422, "CHECKOUT_FAILED", "Stellar rejected the payment in simulation. Is the payer funded with the payment token?");
    }
  }
}

function requireAccount(a: unknown): asserts a is string {
  if (typeof a !== "string" || !StrKey.isValidEd25519PublicKey(a)) {
    throw new ApiError(400, "BAD_REQUEST", "account must be a Stellar public key (G...)");
  }
}
