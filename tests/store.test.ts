import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { openStore } from "../lib/service";
import { ApiError } from "../lib/service/errors";
import { RedisStore } from "../lib/service/redis-store";

/** Same checks for every storage. Runs on SQLite, or on Redis when KV_REST_API_URL is set (use an empty database). */
test("store", async () => {
  process.env.SERVICE_DB ??= ":memory:";
  const s = openStore();
  const id = () => randomBytes(6).toString("hex");
  const [a, b, now] = [`acc-${id()}`, `acc-${id()}`, 1_800_000_000];

  assert.equal(await s.serverSecret(), await s.serverSecret());
  const mac = id();
  assert.equal(await s.useLogin(mac, now + 300, now), true);
  assert.equal(await s.useLogin(mac, now + 300, now), false);

  const keys = Array.from({ length: 6 }, (_, i) => ({ id: id(), hash: id(), account: a, name: `k${i}`, prefix: "p", created_at: now }));
  const added = await Promise.all(keys.map((k) => s.addKey(k, 3)));
  assert.equal(added.filter(Boolean).length, 3);
  const list = await s.keys(a);
  assert.equal(list.length, 3);
  const hashOf = (kid: string) => keys.find((k) => k.id === kid)!.hash;
  assert.equal((await s.findKey(hashOf(list[2].id)))?.rank, 2);
  assert.equal(await s.deleteKey(b, list[0].id), false);
  assert.equal(await s.deleteKey(a, list[0].id), true);
  assert.equal(await s.findKey(hashOf(list[0].id)), null);
  assert.equal((await s.findKey(hashOf(list[2].id)))?.rank, 1);
  assert.deepEqual(await s.keys(b), []);

  const used = await Promise.all(Array.from({ length: 20 }, () => s.consume(a, "m", 7, now, now + 60)));
  assert.deepEqual(used.filter(Boolean).sort(), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(await s.used(a, "m"), 7);
  assert.equal(await s.used(b, "m"), 0);

  const hook = (account: string, at: number) => ({ id: id(), account, url: "https://x", secret: "s", created_at: at });
  const [h1, h2, h3] = [hook(a, 1), hook(a, 2), hook(b, 3)];
  assert.deepEqual([await s.addHook(h1, 1), await s.addHook(h2, 1), await s.addHook(h3, 1)], [true, false, true]);
  assert.deepEqual((await s.hooks(a)).map((h) => ({ ...h })), [h1]);
  assert.equal(await s.deleteHook(b, h1.id), false);
  assert.equal(await s.deleteHook(a, h1.id), true);
  assert.deepEqual((await s.hooks()).map((h) => h.id).filter((x) => [h1.id, h3.id].includes(x)), [h3.id]);

  const feed = `F${id()}`;
  assert.equal(await s.lastIncident(feed), null);
  await s.addIncident({ feed, status: "DIVERGENCE", previous: null, median: "1", at: now });
  const last = await s.addIncident({ feed, status: "OK", previous: "DIVERGENCE", median: null, at: now + 9 });
  assert.deepEqual({ ...(await s.lastIncident(feed)) }, last);
  assert.deepEqual((await s.incidents(now + 1)).map((i) => ({ ...i })), [last]);
});

test("a storage problem says what to fix and never shows the token", async (t) => {
  let answer: [number, object | string] = [200, {}];
  const http = createServer((_, res) => res.writeHead(answer[0]).end(typeof answer[1] === "string" ? answer[1] : JSON.stringify(answer[1])));
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  t.after(() => http.close());
  t.mock.method(console, "error", () => {});
  const s = new RedisStore(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, "top-secret");
  const cases: [typeof answer, RegExp][] = [
    [[400, { error: "NOPERM this user has no permissions to run the 'set' command" }], /read-only/],
    [[401, { error: "WRONGPASS invalid or missing auth token" }], /not accepted/],
    [[500, { error: "boom" }], /returned an error/],
    [[200, "<html>"], /returned an error|does not answer/],
  ];
  for (const [a, want] of cases) {
    answer = a;
    await assert.rejects(s.serverSecret(), (e) => e instanceof ApiError && e.code === "STORAGE_UNAVAILABLE" && want.test(e.message) && !e.message.includes("top-secret"));
  }
  await assert.rejects(new RedisStore("http://127.0.0.1:9", "x").serverSecret(), /does not answer/);
});

test("pasted storage settings are cleaned, a wrong address is refused", () => {
  const { KV_REST_API_URL: url, KV_REST_API_TOKEN: token } = process.env;
  try {
    process.env.KV_REST_API_TOKEN = '"tok"\n';
    process.env.KV_REST_API_URL = ' "https://example.upstash.io"\n';
    assert.ok(openStore() instanceof RedisStore);
    process.env.KV_REST_API_URL = "rediss://default:x@example.upstash.io:6379";
    assert.throws(() => openStore(), /must be the REST address/);
  } finally {
    if (url === undefined) delete process.env.KV_REST_API_URL; else process.env.KV_REST_API_URL = url;
    if (token === undefined) delete process.env.KV_REST_API_TOKEN; else process.env.KV_REST_API_TOKEN = token;
  }
});
