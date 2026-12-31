import { randomBytes } from "node:crypto";
import { ApiError } from "./errors";
import type { HookRow, Incident, KeyRow, Store } from "./store";

const P = "lpg:stellar:";
const MAX_INCIDENTS = 1_000;

// Each script does its check and its write in one step, so parallel calls cannot pass a limit.
const ADD_KEY = `if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('ZADD', KEYS[1], redis.call('INCR', KEYS[3]), ARGV[2]); redis.call('SET', KEYS[2], ARGV[3]); return 1`;
const ADD_HOOK = `if redis.call('SCARD', KEYS[1]) >= tonumber(ARGV[1]) then return 0 end
redis.call('SADD', KEYS[1], ARGV[2]); redis.call('HSET', KEYS[2], ARGV[2], ARGV[3]); return 1`;
const CONSUME = `if tonumber(redis.call('GET', KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 0 end
local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[2]) end; return n`;

/** Tells the operator what to fix. The details go to the log; the token and the data never do. */
function storageError(command: string, status: number, error: string) {
  console.error(`Redis ${command} failed: HTTP ${status} ${error}`);
  const why = /NOPERM|read.?only/i.test(error)
    ? "KV_REST_API_TOKEN is a read-only token; use the standard one"
    : status === 401 || /WRONGPASS|unauthorized/i.test(error)
      ? "KV_REST_API_TOKEN is not accepted by this database"
      : status === 0
        ? "KV_REST_API_URL does not answer"
        : "the database returned an error";
  return new ApiError(503, "STORAGE_UNAVAILABLE", `Key storage is not available: ${why}`);
}

/** Upstash Redis / Vercel KV over REST. Works on serverless hosting, where local files do not last. */
export class RedisStore implements Store {
  constructor(private readonly url: string, private readonly token: string) {}

  private async cmd<T>(...command: (string | number)[]): Promise<T> {
    let status = 0;
    let body: { result?: T; error?: string } = {};
    try {
      const r = await fetch(this.url, {
        method: "POST",
        headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
        body: JSON.stringify(command),
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      status = r.status;
      body = (await r.json()) as typeof body;
    } catch (e) {
      body = { error: `no usable answer (${(e as Error).name})` };
    }
    if (status !== 200 || body.error) throw storageError(String(command[0]), status, body.error ?? "");
    return body.result as T;
  }

  async serverSecret() {
    await this.cmd("SET", `${P}secret`, randomBytes(32).toString("hex"), "NX");
    return this.cmd<string>("GET", `${P}secret`);
  }

  async useLogin(mac: string, expiresAt: number, now: number) {
    return (await this.cmd("SET", `${P}login:${mac}`, 1, "NX", "EX", Math.max(1, expiresAt - now + 1))) === "OK";
  }

  async addKey(k: KeyRow & { hash: string }, max: number) {
    const { hash, ...row } = k;
    return (await this.cmd("EVAL", ADD_KEY, 3, `${P}keys:${k.account}`, `${P}key:${hash}`, `${P}seq`, max, hash, JSON.stringify(row))) === 1;
  }

  private async keysWithHash(account: string): Promise<{ hash: string; row: KeyRow }[]> {
    const hashes = await this.cmd<string[]>("ZRANGE", `${P}keys:${account}`, 0, -1);
    if (hashes.length === 0) return [];
    const rows = await this.cmd<(string | null)[]>("MGET", ...hashes.map((h) => `${P}key:${h}`));
    return hashes.flatMap((hash, i) => (rows[i] ? [{ hash, row: JSON.parse(rows[i]) as KeyRow }] : []));
  }

  async keys(account: string) {
    return (await this.keysWithHash(account)).map((k) => k.row);
  }

  async findKey(hash: string) {
    const raw = await this.cmd<string | null>("GET", `${P}key:${hash}`);
    if (!raw) return null;
    const row = JSON.parse(raw) as KeyRow;
    const rank = await this.cmd<number | null>("ZRANK", `${P}keys:${row.account}`, hash);
    return rank === null ? null : { ...row, rank };
  }

  async deleteKey(account: string, id: string) {
    const k = (await this.keysWithHash(account)).find((x) => x.row.id === id);
    if (!k) return false;
    await this.cmd("DEL", `${P}key:${k.hash}`); // first: from here on the key is refused
    await this.cmd("ZREM", `${P}keys:${account}`, k.hash);
    return true;
  }

  async used(account: string, bucket: string) {
    return Number((await this.cmd<string | null>("GET", `${P}use:${account}:${bucket}`)) ?? 0);
  }

  async consume(account: string, bucket: string, limit: number, now: number, expiresAt: number) {
    return Number(await this.cmd("EVAL", CONSUME, 1, `${P}use:${account}:${bucket}`, limit, expiresAt - now));
  }

  async purgeUsage() {
    // Redis expires counters by itself.
  }

  async addHook(h: HookRow, max: number) {
    return (await this.cmd("EVAL", ADD_HOOK, 2, `${P}hooks:${h.account}`, `${P}hooks`, max, h.id, JSON.stringify(h))) === 1;
  }

  async hooks(account?: string) {
    const rows = (await this.cmd<string[]>("HVALS", `${P}hooks`)).map((x) => JSON.parse(x) as HookRow);
    return rows
      .filter((h) => !account || h.account === account)
      .sort((a, b) => a.created_at - b.created_at || a.id.localeCompare(b.id));
  }

  async deleteHook(account: string, id: string) {
    if ((await this.cmd<number>("SREM", `${P}hooks:${account}`, id)) !== 1) return false;
    await this.cmd("HDEL", `${P}hooks`, id);
    return true;
  }

  async lastIncident(feed: string) {
    const raw = await this.cmd<string | null>("GET", `${P}last:${feed}`);
    return raw ? (JSON.parse(raw) as Incident) : null;
  }

  async addIncident(i: Omit<Incident, "id">) {
    const incident: Incident = { id: await this.cmd<number>("INCR", `${P}incident-seq`), ...i };
    const raw = JSON.stringify(incident);
    await this.cmd("LPUSH", `${P}incidents`, raw);
    await this.cmd("LTRIM", `${P}incidents`, 0, MAX_INCIDENTS - 1);
    await this.cmd("SET", `${P}last:${i.feed}`, raw);
    return incident;
  }

  async incidents(since: number, limit = 100) {
    const rows = await this.cmd<string[]>("LRANGE", `${P}incidents`, 0, limit - 1);
    return rows.map((x) => JSON.parse(x) as Incident).filter((i) => i.at >= since);
  }
}
