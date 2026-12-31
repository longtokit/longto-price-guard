import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

export interface KeyRow { id: string; account: string; name: string; prefix: string; created_at: number }
export interface HookRow { id: string; account: string; url: string; secret: string; created_at: number }
export interface Incident { id: number; feed: string; status: string; previous: string | null; median: string | null; at: number }

/** What the service stores. `SqliteStore` is for one server, `RedisStore` for serverless hosting. */
export interface Store {
  serverSecret(): Promise<string>;
  useLogin(mac: string, expiresAt: number, now: number): Promise<boolean>;
  addKey(k: KeyRow & { hash: string }, max: number): Promise<boolean>;
  keys(account: string): Promise<KeyRow[]>;
  findKey(hash: string): Promise<(KeyRow & { rank: number }) | null>;
  deleteKey(account: string, id: string): Promise<boolean>;
  used(account: string, bucket: string): Promise<number>;
  /** Adds one call and returns the new count, or 0 when the bucket is full. */
  consume(account: string, bucket: string, limit: number, now: number, expiresAt: number): Promise<number>;
  purgeUsage(now: number): Promise<void>;
  addHook(h: HookRow, max: number): Promise<boolean>;
  hooks(account?: string): Promise<HookRow[]>;
  deleteHook(account: string, id: string): Promise<boolean>;
  lastIncident(feed: string): Promise<Incident | null>;
  addIncident(i: Omit<Incident, "id">): Promise<Incident>;
  incidents(since: number, limit?: number): Promise<Incident[]>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS keys (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, hash TEXT UNIQUE NOT NULL,
  account TEXT NOT NULL, name TEXT NOT NULL, prefix TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS keys_account ON keys(account);
CREATE TABLE IF NOT EXISTS usage (account TEXT, bucket TEXT, n INTEGER NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (account, bucket));
CREATE TABLE IF NOT EXISTS hooks (id TEXT PRIMARY KEY, account TEXT NOT NULL, url TEXT NOT NULL, secret TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS used_logins (mac TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY AUTOINCREMENT, feed TEXT NOT NULL, status TEXT NOT NULL, previous TEXT, median TEXT, at INTEGER NOT NULL);
`;

/** SQLite storage, shared by the web process and the watcher. API keys are stored as hashes only. */
export class SqliteStore implements Store {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
    this.db.exec(SCHEMA);
  }

  /** Signs login challenges and sessions. Created on first use, so there is nothing to configure. */
  async serverSecret(): Promise<string> {
    this.db.prepare("INSERT OR IGNORE INTO meta VALUES ('secret', ?)").run(randomBytes(32).toString("hex"));
    return (this.db.prepare("SELECT v FROM meta WHERE k = 'secret'").get() as { v: string }).v;
  }

  /** True the first time a login is seen, false on replay. */
  async useLogin(mac: string, expiresAt: number, now: number): Promise<boolean> {
    this.db.prepare("DELETE FROM used_logins WHERE expires_at < ?").run(now);
    return this.db.prepare("INSERT OR IGNORE INTO used_logins VALUES (?, ?)").run(mac, expiresAt).changes === 1;
  }

  /** Inserts only while the account has fewer than `max` keys (checked in the same statement). */
  async addKey(k: KeyRow & { hash: string }, max: number): Promise<boolean> {
    return (
      this.db
        .prepare(
          `INSERT INTO keys (id, hash, account, name, prefix, created_at)
           SELECT ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM keys WHERE account = ?) < ?`,
        )
        .run(k.id, k.hash, k.account, k.name, k.prefix, k.created_at, k.account, max).changes === 1
    );
  }

  async keys(account: string): Promise<KeyRow[]> {
    return this.db
      .prepare("SELECT id, account, name, prefix, created_at FROM keys WHERE account = ? ORDER BY seq")
      .all(account) as unknown as KeyRow[];
  }

  /** The key and its position (0 = oldest) among the account's keys. */
  async findKey(hash: string): Promise<(KeyRow & { rank: number }) | null> {
    const r = this.db
      .prepare(
        `SELECT id, account, name, prefix, created_at,
          (SELECT COUNT(*) FROM keys o WHERE o.account = k.account AND o.seq < k.seq) AS rank
         FROM keys k WHERE hash = ?`,
      )
      .get(hash);
    return (r as unknown as KeyRow & { rank: number }) ?? null;
  }

  async deleteKey(account: string, id: string): Promise<boolean> {
    return this.db.prepare("DELETE FROM keys WHERE account = ? AND id = ?").run(account, id).changes === 1;
  }

  async used(account: string, bucket: string): Promise<number> {
    const r = this.db.prepare("SELECT n FROM usage WHERE account = ? AND bucket = ?").get(account, bucket);
    return (r as { n: number } | undefined)?.n ?? 0;
  }

  /** Adds one call unless the bucket is full. Atomic, so parallel calls cannot exceed `limit`. */
  async consume(account: string, bucket: string, limit: number, _now: number, expiresAt: number): Promise<number> {
    const r = this.db
      .prepare(
        `INSERT INTO usage VALUES (?, ?, 1, ?)
         ON CONFLICT (account, bucket) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n`,
      )
      .get(account, bucket, expiresAt, limit);
    return (r as { n: number } | undefined)?.n ?? 0;
  }

  async purgeUsage(now: number): Promise<void> {
    this.db.prepare("DELETE FROM usage WHERE expires_at < ?").run(now);
  }

  async addHook(h: HookRow, max: number): Promise<boolean> {
    return (
      this.db
        .prepare("INSERT INTO hooks SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM hooks WHERE account = ?) < ?")
        .run(h.id, h.account, h.url, h.secret, h.created_at, h.account, max).changes === 1
    );
  }

  async hooks(account?: string): Promise<HookRow[]> {
    const rows = account
      ? this.db.prepare("SELECT * FROM hooks WHERE account = ? ORDER BY created_at, id").all(account)
      : this.db.prepare("SELECT * FROM hooks ORDER BY created_at, id").all();
    return rows as unknown as HookRow[];
  }

  async deleteHook(account: string, id: string): Promise<boolean> {
    return this.db.prepare("DELETE FROM hooks WHERE account = ? AND id = ?").run(account, id).changes === 1;
  }

  async lastIncident(feed: string): Promise<Incident | null> {
    return (this.db.prepare("SELECT * FROM incidents WHERE feed = ? ORDER BY id DESC LIMIT 1").get(feed) as unknown as Incident) ?? null;
  }

  async addIncident(i: Omit<Incident, "id">): Promise<Incident> {
    const r = this.db
      .prepare("INSERT INTO incidents (feed, status, previous, median, at) VALUES (?, ?, ?, ?, ?)")
      .run(i.feed, i.status, i.previous, i.median, i.at);
    return { id: Number(r.lastInsertRowid), ...i };
  }

  async incidents(since: number, limit = 100): Promise<Incident[]> {
    return this.db.prepare("SELECT * FROM incidents WHERE at >= ? ORDER BY id DESC LIMIT ?").all(since, limit) as unknown as Incident[];
  }
}
