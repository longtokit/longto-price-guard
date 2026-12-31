import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import type { GuardStatusName, Report } from "../lib/guard";
import type { Chain, OnChainSubscription } from "../lib/service/chain";
import { handleV1 } from "../lib/service/http";
import { PriceGuardService } from "../lib/service/service";
import { SqliteStore } from "../lib/service/store";
import { tick, tickAll } from "../lib/service/watcher";
import { assertPublicHttps, deliver, isPublicIp, signWebhook } from "../lib/service/webhooks";
import { StellarPriceGuard, StellarPriceGuardAccount, StellarPriceGuardBilling, StellarPriceGuardError, UnsafePriceError, verifyWebhook } from "../packages/sdk/src";

const DAY = 86_400;
const sign = (k: Keypair) => (m: string) => Buffer.from(k.signMessage(m)).toString("base64");
const code = (c: string) => (e: unknown) => e instanceof StellarPriceGuardError && e.code === c;

/** Service + SDK wired together in memory; only Stellar is faked. */
function setup() {
  const t = { now: 1_800_000_000, status: "OK" as GuardStatusName, down: false, subs: new Map<string, OnChainSubscription>() };
  const report = (feed: string): Report => ({
    feed, status: t.status, median: 1.0676, medianRaw: "106760000000000", freshCount: 3, minSources: 2,
    maxAgeSecs: 900, maxDeviationBps: 200, checkedAt: t.now,
    readings: [{ oracle: "C1", label: "A", status: "OK", price: 1.0676, timestamp: t.now - 7, ageSecs: 7, deviationBps: 0 }],
  });
  const chain: Chain = {
    feeds: () => [{ feed: "EURUSD_LIVE", live: true }, { feed: "EURUSD", live: false }],
    report: async (f) => { if (t.down) throw new Error("rpc"); return report(f); },
    subscription: async (a) => { if (t.down) throw new Error("rpc"); return t.subs.get(a) ?? null; },
    checkout: async () => ({ xdr: "AAAA", contract: "C", token: "XLM" }),
  };
  const store = new SqliteStore(":memory:");
  const service = new PriceGuardService(store, chain, () => t.now);
  // Each call comes from its own address: the limit per address is not under test here.
  const fetchImpl = (async (url: string, init: RequestInit) =>
    handleV1(new Request(url, { ...init, headers: { ...init.headers, "x-real-ip": randomUUID() } }), new URL(url).pathname.replace("/api/v1/stellar/", "").split("/"), service)) as typeof fetch;
  const o = { baseUrl: "http://x", fetch: fetchImpl, retries: 0 };
  const user = Keypair.random();
  const login = (k = user) => StellarPriceGuardAccount.login({ ...o, account: k.publicKey(), signMessage: sign(k) });
  const pay = (plan: number, days = 30, k = user) => t.subs.set(k.publicKey(), { plan, expiresAt: t.now + days * DAY });
  return { t, store, service, o, user, login, pay, client: (apiKey: string) => new StellarPriceGuard({ ...o, apiKey }) };
}

test("free account: login, key, price", async () => {
  const s = setup();
  const acc = await s.login();
  const { key } = await acc.createKey("bot");
  const p = await s.client(key).getPrice("EURUSD");
  assert.equal(p.price, "106760000000000");
  assert.equal(p.oldestReadingAt, s.t.now - 7);
  const info = await acc.info();
  assert.equal(info.plan.slug, "free");
  assert.equal(info.usage.calls, 1);
  await assert.rejects(acc.createKey("second"), code("KEY_LIMIT"));
});

test("usage tells successful, refused and failed calls apart", async () => {
  const s = setup();
  const acc = await s.login();
  const g = s.client((await acc.createKey("bot")).key);
  await g.getPrice("EURUSD");
  await g.incidents();
  s.t.now += 5;
  s.t.status = "DIVERGENCE";
  await assert.rejects(g.getPrice("EURUSD"), code("DIVERGENCE"));
  await g.check("EURUSD"); // a report about an unsafe price is still an answer
  await assert.rejects(g.getPrice("NOPE"), code("UNKNOWN_FEED"));
  const { calls, succeeded, refused } = (await acc.info()).usage;
  assert.deepEqual({ calls, succeeded, refused }, { calls: 5, succeeded: 3, refused: 1 });
});

test("unsafe price is an error with no price in it", async () => {
  const s = setup();
  const { key } = await (await s.login()).createKey("bot");
  s.t.status = "DIVERGENCE";
  await assert.rejects(s.client(key).getPrice("EURUSD"), (e: unknown) =>
    e instanceof UnsafePriceError && e.code === "DIVERGENCE" && !("price" in e.details));
  assert.equal((await s.client(key).check("EURUSD")).status, "DIVERGENCE");
});

test("login rejects wrong signer, replay, expiry and edits", async () => {
  const s = setup();
  const account = s.user.publicKey();
  const { message } = await s.service.challenge(account);
  await assert.rejects(s.service.login(account, message, sign(Keypair.random())(message)), /invalid/);
  await assert.rejects(s.service.login(account, message, "%%%"), /invalid/);
  const edited = message.replace(/Expires: \d+/, "Expires: 9999999999");
  await assert.rejects(s.service.login(account, edited, sign(s.user)(edited)), /invalid/);
  const { token } = await s.service.login(account, message, sign(s.user)(message));
  await assert.rejects(s.service.login(account, message, sign(s.user)(message)), /invalid/);
  const late = (await s.service.challenge(account)).message;
  s.t.now += 301;
  await assert.rejects(s.service.login(account, late, sign(s.user)(late)), /invalid/);
  assert.equal(await s.service.session(token), account);
  await assert.rejects(s.service.session(token.replace(account, Keypair.random().publicKey())), /Log in/);
  s.t.now += 3600;
  await assert.rejects(s.service.session(token), /Log in/);
});

test("organisation keys follow the on-chain plan, also after it lapses", async () => {
  const s = setup();
  s.pay(2);
  const acc = await s.login();
  const keys = [];
  for (let i = 0; i < 10; i++) keys.push((await acc.createKey(`member ${i}`)).key);
  await assert.rejects(acc.createKey("11th"), code("KEY_LIMIT"));
  await s.client(keys[9]).getPrice("EURUSD");
  s.t.now += 30 * DAY; // exactly at expiry
  await assert.rejects(s.client(keys[9]).getPrice("EURUSD"), code("KEY_LIMIT"));
  await s.client(keys[0]).getPrice("EURUSD"); // oldest key falls back to Free
});

test("rate limit is per account and resets; revoked key stops at once", async () => {
  const s = setup();
  const acc = await s.login();
  const k = await acc.createKey("bot");
  const r = await Promise.allSettled(Array.from({ length: 15 }, () => s.client(k.key).check("EURUSD")));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 10);
  s.t.now += 60;
  await s.client(k.key).check("EURUSD");
  await acc.revokeKey(k.id);
  await assert.rejects(s.client(k.key).check("EURUSD"), code("INVALID_API_KEY"));
});

test("monthly quota", async () => {
  const s = setup();
  const { key } = await (await s.login()).createKey("bot");
  const month = new Date(s.t.now * 1000).toISOString().slice(0, 7);
  for (let i = 0; i < 5000; i++) await s.store.consume(s.user.publicKey(), month, 5000, s.t.now, s.t.now + DAY);
  const g = s.client(key);
  const before = g.quota;
  assert.equal(before, null);
  await assert.rejects(g.check("EURUSD"), code("QUOTA_EXCEEDED"));
  assert.equal(g.quota?.remaining, 0);
});

test("every answer says how many calls are left", async () => {
  const s = setup();
  const acc = await s.login();
  const g = s.client((await acc.createKey("bot")).key);
  await g.getPrice("EURUSD");
  const next = Date.UTC(2027, 1) / 1000; // the test clock is in January 2027
  assert.deepEqual(g.quota, { limit: 5000, remaining: 4999, resetAt: next });
  s.t.now += 5;
  s.t.status = "DIVERGENCE";
  await assert.rejects(g.getPrice("EURUSD"), code("DIVERGENCE"));
  assert.equal(g.quota?.remaining, 4998); // a refusal counts and says so
  s.t.now += 5;
  s.t.down = true;
  await assert.rejects(g.getPrice("EURUSD"), code("CHAIN_UNAVAILABLE"));
  assert.equal(g.quota?.remaining, 4997);
  s.t.down = false;
  assert.equal((await acc.info()).usage.resetAt, next);
});

test("accounts cannot touch each other's keys", async () => {
  const s = setup();
  const k = await (await s.login()).createKey("bot");
  const other = await s.login(Keypair.random());
  await assert.rejects(other.revokeKey(k.id), code("NOT_FOUND"));
  assert.deepEqual(await other.keys(), []);
});

test("API key is not a session and the other way round", async () => {
  const s = setup();
  const { key } = await (await s.login()).createKey("bot");
  const asSession = await handleV1(new Request("http://x", { headers: { authorization: `Bearer ${key}` } }), ["keys"], s.service);
  assert.equal(asSession.status, 401);
  await assert.rejects(s.client("nope").check("EURUSD"), code("INVALID_API_KEY"));
});

test("Stellar outage gives 503, never a silent downgrade or old price", async () => {
  const s = setup();
  s.pay(2);
  const { key } = await (await s.login()).createKey("bot");
  await s.client(key).getPrice("EURUSD");
  s.t.now += 40;
  s.t.down = true;
  await assert.rejects(s.client(key).getPrice("EURUSD"), code("CHAIN_UNAVAILABLE"));
  s.t.down = false;
  await s.client(key).getPrice("EURUSD");
});

test("each feed has its own report and its own incidents", async () => {
  const s = setup();
  const { key } = await (await s.login()).createKey("bot");
  assert.equal((await s.client(key).check("EURUSD_LIVE")).feed, "EURUSD_LIVE");
  assert.equal((await s.client(key).check("EURUSD")).feed, "EURUSD");
  await assert.rejects(s.client(key).check("BTCUSD"), code("UNKNOWN_FEED"));
  s.t.now += 5;
  s.t.status = "DIVERGENCE";
  assert.deepEqual((await tickAll(s.service, s.store)).map((r) => "incident" in r && r.incident?.feed), ["EURUSD_LIVE", "EURUSD"]);
  s.t.now += 5;
  s.t.down = true;
  assert.ok((await tickAll(s.service, s.store)).every((r) => "error" in r));
});

test("bad requests", async () => {
  const s = setup();
  const call = async (method: string, path: string[], body?: string) =>
    (await handleV1(new Request("http://x", { method, body }), path, s.service)).status;
  assert.equal(await call("POST", ["auth", "challenge"], "{"), 400);
  assert.equal(await call("POST", ["auth", "challenge"], '{"account":"G123"}'), 400);
  assert.equal(await call("GET", ["price", "EURUSD"]), 401);
  assert.equal(await call("GET", ["nope"]), 404);
  assert.equal(await call("GET", ["price", "EURUSD", "x"]), 404);
  const b = new StellarPriceGuardBilling(s.o);
  assert.equal((await b.plans()).length, 4);
  const payer = s.user.publicKey();
  assert.equal((await b.checkout({ payer, plan: "team", periods: 3 })).total, 597);
  await assert.rejects(b.checkout({ payer, plan: "free" }), code("BAD_REQUEST"));
  await assert.rejects(b.checkout({ payer, plan: "team", periods: 1.5 }), code("BAD_REQUEST"));
});

test("checkout says when the account must sign a plan change too", async () => {
  const s = setup();
  const treasury = Keypair.random().publicKey();
  const account = s.user.publicKey();
  const needs = async (payer: string, plan: string) => (await s.service.checkout({ payer, account, plan })).needsAccountSignature;
  assert.equal(await needs(treasury, "team"), false); // no plan yet
  s.pay(1);
  s.t.now += 31; // past the subscription cache
  assert.equal(await needs(treasury, "developer"), false); // same plan: more time
  assert.equal(await needs(treasury, "team"), true);
  assert.equal(await needs(account, "team"), false); // the payer is the account
});

test("watcher alerts once per change, only paying accounts", async () => {
  const s = setup();
  const payer = Keypair.random();
  s.pay(1, 30, payer);
  await s.store.addHook({ id: "a", account: payer.publicKey(), url: "https://a", secret: "s", created_at: 1 }, 9);
  await s.store.addHook({ id: "b", account: payer.publicKey(), url: "https://over-limit", secret: "s", created_at: 2 }, 9);
  await s.store.addHook({ id: "c", account: s.user.publicKey(), url: "https://free", secret: "s", created_at: 3 }, 9);
  const sent: string[] = [];
  const run = () => { s.t.now += 15; return tick(s.service, s.store, "EURUSD", async (h) => { sent.push(h.url); return true; }); };
  assert.equal((await run()).incident, null); // healthy start is not an incident
  s.t.status = "DIVERGENCE";
  assert.equal((await run()).incident?.status, "DIVERGENCE");
  assert.equal((await run()).incident, null);
  s.t.status = "OK";
  assert.equal((await run()).incident?.previous, "DIVERGENCE");
  assert.deepEqual(sent, ["https://a", "https://a"]);
  const { key } = await (await s.login()).createKey("bot");
  assert.equal((await s.client(key).incidents()).length, 2);
});

test("webhook signature round trip, retry, tampering", async () => {
  const now = Math.floor(Date.now() / 1000);
  let calls = 0;
  let got: { body: string; sig: string } | undefined;
  const send = (async (_u: string, i: RequestInit) => {
    if (++calls === 1) return new Response(null, { status: 500 });
    got = { body: i.body as string, sig: (i.headers as Record<string, string>)["x-price-guard-signature"] };
    return new Response(null, { status: 204 });
  }) as typeof fetch;
  assert.equal(await deliver({ url: "https://a", secret: "s1" }, '{"type":"stellar.guard.status_changed"}', now, send, async () => {}), true);
  assert.equal(calls, 2);
  assert.equal((await verifyWebhook(got!.body, got!.sig, "s1")).type, "stellar.guard.status_changed");
  await assert.rejects(verifyWebhook(got!.body + " ", got!.sig, "s1"), code("BAD_SIGNATURE"));
  await assert.rejects(verifyWebhook(got!.body, got!.sig, "s2"), code("BAD_SIGNATURE"));
  await assert.rejects(verifyWebhook("{}", signWebhook("s1", "{}", now - 1000), "s1"), code("BAD_SIGNATURE"));
});

test("webhook URLs cannot reach private networks", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.1.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "2002:7f00:1::"]) {
    assert.equal(isPublicIp(ip), false, ip);
  }
  assert.equal(isPublicIp("8.8.8.8"), true);
  assert.equal(isPublicIp("2606:4700::1111"), true);
  for (const u of ["http://8.8.8.8/", "https://127.0.0.1/", "https://[::1]/", "https://2130706433/", "https://u:p@8.8.8.8/", "x"]) {
    await assert.rejects(assertPublicHttps(u), Error, u);
  }
  await assertPublicHttps("https://8.8.8.8/hook");
});
