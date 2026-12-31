import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Keypair } from "@stellar/stellar-sdk";
import ts from "typescript";
import type { Chain } from "../lib/service/chain";
import { handleV1 } from "../lib/service/http";
import { PLANS } from "../lib/service/plans";
import { PriceGuardService } from "../lib/service/service";
import { SqliteStore } from "../lib/service/store";
import { signWebhook } from "../lib/service/webhooks";
import { StellarPriceGuardAccount } from "../packages/sdk/src";

const guide = readFileSync("content/guide/examples.md", "utf8");
/** Every "Save this as `file`" block of the page. */
const files = new Map([...guide.matchAll(/Save this as `([^`]+)`[^\n]*\n\n```\w+\n([\s\S]*?)```/g)].map((m) => [m[1], m[2]]));

const now = () => Math.floor(Date.now() / 1000);
const until = async (ok: () => boolean) => {
  // Well above the 5 seconds that guard.mjs keeps an answer, also on a busy machine.
  for (let i = 0; i < 600 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), "timed out");
};

/** The page's files in an empty project, next to the real API. Only Stellar is faked. */
async function project(t: { after(f: () => void): void }) {
  const s = { status: "OK", calls: 0, use: async (_n: number) => {} };
  const chain = {
    feeds: () => [{ feed: "EURUSD_LIVE", live: true }],
    report: async (feed: string) => ({
      feed, status: s.status, median: 1.06765456516932, medianRaw: "106765456516932", freshCount: 2, checkedAt: now(),
      readings: [{ status: "OK", timestamp: now() }],
    }),
    subscription: async () => ({ plan: 1, expiresAt: now() + 86_400 }),
  } as unknown as Chain;
  const store = new SqliteStore(":memory:");
  const service = new PriceGuardService(store, chain);
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (req.url!.includes("/price/")) s.calls++;
    const u = new URL(req.url!, "http://x");
    const r = await handleV1(new Request(u, { method: req.method, headers: req.headers as Record<string, string>, body: body || undefined }), u.pathname.slice(16).split("/"), service);
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  t.after(() => { http.closeAllConnections(); http.close(); });
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;

  const me = Keypair.random();
  const account = await StellarPriceGuardAccount.login({ baseUrl: url, account: me.publicKey(), signMessage: (m) => Buffer.from(me.signMessage(m)).toString("base64") });
  const { key } = await account.createKey("examples");
  s.use = async (calls) => {
    const month = new Date().toISOString().slice(0, 7);
    for (let i = 0; i < calls; i++) await store.consume(me.publicKey(), month, 1e9, now(), now() + 60);
  };

  const cwd = mkdtempSync(join(tmpdir(), "price-guard-examples-"));
  for (const [name, text] of files) writeFileSync(join(cwd, name), text);
  writeFileSync(join(cwd, ".env"), files.get(".env")!.replace("paste-your-api-key-here", key).replace("https://stellar.longtokit.xyz", url));
  const sdk = join(cwd, "node_modules", "@longtokit", "stellar");
  mkdirSync(sdk, { recursive: true });
  writeFileSync(join(sdk, "package.json"), `{ "type": "module", "exports": "./index.js" }`);
  writeFileSync(join(sdk, "index.js"), ts.transpileModule(readFileSync("packages/sdk/src/index.ts", "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);

  const env = { PATH: process.env.PATH, NO_PROXY: "*" } as unknown as NodeJS.ProcessEnv;
  const run = (command: string) => new Promise<{ exit: number; out: string }>((done) =>
    execFile("bash", ["-c", command], { cwd, env, timeout: 20_000 }, (e, out, err) => done({ exit: e ? Number(e.code ?? -1) : 0, out: out + err })));
  const start = (file: string, more: Record<string, string> = {}) => {
    const p: ChildProcess = spawn(process.execPath, ["--env-file=.env", file], { cwd, env: { ...env, ...more } });
    const log = { text: "", exit: null as number | null };
    p.stdout!.on("data", (d) => { log.text += d; });
    p.stderr!.on("data", (d) => { log.text += d; });
    p.on("exit", (c) => { log.exit = c; });
    t.after(() => { p.kill(); });
    return log;
  };
  const wrongKey = () => writeFileSync(join(cwd, ".env"), `LPG_STELLAR_KEY=lpg_stellar_test_wrong\nPRICE_GUARD_URL=${url}\n`);
  return { s, run, start, wrongKey };
}

const freePort = () => new Promise<number>((done) => {
  const x = createServer().listen(0, "127.0.0.1", () => { const { port } = x.address() as AddressInfo; x.close(() => done(port)); });
});

const PYTHON = "set -a; . ./.env; set +a; python3 price_guard.py";

test("code templates: one-off programs", async (t) => {
  assert.deepEqual([...files.keys()].sort(), [".env", "alerts.mjs", "bot.mjs", "check.sh", "convert.mjs", "guard.mjs", "price_guard.py", "server.mjs", "tool.mjs"]);
  const { s, run, wrongKey } = await project(t);
  const convert = "node --env-file=.env convert.mjs 10000";
  const tool = "node --env-file=.env tool.mjs";

  assert.deepEqual(await run(convert), { exit: 0, out: "10000 EUR cents = 10676 USD cents, agreed by 2 oracles\n" });
  await s.use(170_000); // 85% of the Developer plan
  assert.match((await run(convert)).out, /Price Guard: 29\d{3} of 200000 calls left until/);
  assert.match((await run(tool)).out, /"SAFE".*1\.06765/);
  assert.equal((await run("bash check.sh")).exit, 0);
  assert.match((await run(PYTHON)).out, /1\.06765456516932\n$/);

  s.status = "DIVERGENCE";
  await new Promise((r) => setTimeout(r, 3100)); // the API shares a report for 2 seconds
  for (const c of [convert, "bash check.sh", PYTHON]) {
    const r = await run(c);
    assert.equal(r.exit, 3, `${c}: ${r.out}`);
    assert.doesNotMatch(r.out, /1\.067|10676/);
  }
  assert.match((await run(tool)).out, /"REFUSED".*DIVERGENCE/);

  wrongKey();
  for (const c of [convert, "bash check.sh", PYTHON]) assert.equal((await run(c)).exit, 1, c);
});

test("code templates: bot pauses, resumes and stops for a person", async (t) => {
  const { s, start, wrongKey } = await project(t);
  // The bot waits 30 seconds after a refusal; the test does not.
  const bot = start("bot.mjs", { CHECK_EVERY_SECS: "0.1", NODE_OPTIONS: "" });
  await until(() => bot.text.includes("price 1.06765"));
  s.status = "DIVERGENCE";
  await until(() => bot.text.includes("Paused: DIVERGENCE") || bot.exit !== null);
  assert.equal(bot.exit, null);
  wrongKey();
  const second = start("bot.mjs");
  await until(() => second.exit !== null);
  assert.equal(second.exit, 1);
  assert.match(second.text, /Stopped: INVALID_API_KEY/);
});

test("code templates: website shares one call, alerts are verified", async (t) => {
  const { s, start } = await project(t);
  const [port, port2] = [await freePort(), await freePort()];
  const web = start("server.mjs", { PORT: String(port) });
  const rate = () => fetch(`http://127.0.0.1:${port}/rate`).then(async (r) => ({ status: r.status, body: await r.json() }), () => null);
  let first = await rate();
  for (let i = 0; !first && i < 600; i++) { await new Promise((r) => setTimeout(r, 50)); first = await rate(); }
  assert.equal(first?.status, 200, web.text);
  await Promise.all(Array.from({ length: 20 }, rate));
  assert.equal(s.calls, 1);

  const alerts = start("alerts.mjs", { PORT: String(port2), PRICE_GUARD_WEBHOOK_SECRET: "whsec_x" });
  const post = (body: string, secret: string) => fetch(`http://127.0.0.1:${port2}/`, { method: "POST", body, headers: { "x-price-guard-signature": signWebhook(secret, body, now()) } }).then((r) => r.status, () => 0);
  const event = (id: number, feed: string) => JSON.stringify({ type: "stellar.guard.status_changed", data: { id, feed, status: "DIVERGENCE", previous: "OK", median: null, at: now() } });
  let status = 0;
  for (let i = 0; !status && i < 600; i++) { status = await post(event(1, "EURUSD_LIVE"), "whsec_other"); if (!status) await new Promise((r) => setTimeout(r, 50)); }
  assert.equal(status, 401);
  for (const [id, feed] of [[1, "EURUSD_LIVE"], [1, "EURUSD_LIVE"], [2, "EURUSD"]] as const) assert.equal(await post(event(id, feed), "whsec_x"), 204);
  await until(() => alerts.text.includes("Pause: DIVERGENCE (before: OK)"));
  assert.equal(alerts.text.match(/Pause/g)?.length, 1);
});

test("code templates: the plan table matches the plans", () => {
  const rows = [...guide.matchAll(/^\| (\w+) \| [^|]*(?:Every|every)[^|]* \| ([\d,]+) \| ([\d,]+) \|$/gm)];
  assert.equal(rows.length, 4);
  for (const [, name, used, limit] of rows) {
    const plan = PLANS.find((p) => p.name === name)!;
    assert.equal(Number(limit.replaceAll(",", "")), plan.callsPerMonth);
    assert.ok(Number(used.replaceAll(",", "")) < plan.callsPerMonth);
  }
});
