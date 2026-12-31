import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Account, Address, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import type { Chain, CheckoutRequest, OnChainSubscription } from "../lib/service/chain";
import { handleV1 } from "../lib/service/http";
import { PriceGuardService } from "../lib/service/service";
import { SqliteStore } from "../lib/service/store";
import { main } from "../packages/cli/src/main";
import { SUBSCRIPTION_CONTRACT, verifyPayment } from "../packages/cli/src/payment";

const now = () => Math.floor(Date.now() / 1000);

/** The transaction the real API builds: subscribe(payer, account, plan, periods, max_total). */
function subscribeTx(r: CheckoutRequest, o: { contract?: string; fn?: string; units?: bigint; fee?: string } = {}) {
  return new TransactionBuilder(new Account(r.payer, "1"), { fee: o.fee ?? "100000", networkPassphrase: Networks.TESTNET })
    .addOperation(new Contract(o.contract ?? SUBSCRIPTION_CONTRACT).call(
      o.fn ?? "subscribe",
      Address.fromString(r.payer).toScVal(), Address.fromString(r.account).toScVal(),
      nativeToScVal(r.plan, { type: "u32" }), nativeToScVal(r.periods, { type: "u32" }),
      nativeToScVal(o.units ?? BigInt(r.total) * 10_000_000n, { type: "i128" }),
    ))
    .setTimeout(300).build().toXDR();
}

/** The real API and CLI over HTTP. Only Stellar is faked. */
async function setup(t: { after(f: () => void): void }) {
  const s = { status: "OK", rpc: "SUCCESS", sent: 0, tamper: {}, subs: new Map<string, OnChainSubscription>(), order: null as CheckoutRequest | null };
  const chain = {
    feeds: () => [{ feed: "EURUSD_LIVE", live: true }],
    report: async (feed: string) => ({
      feed, status: s.status, median: 1.06, medianRaw: "106000000000000", freshCount: 2, checkedAt: now(),
      readings: [{ status: "OK", timestamp: now() }],
    }),
    subscription: async (a: string) => s.subs.get(a) ?? null,
    checkout: async (r: CheckoutRequest) => { s.order = r; return { xdr: subscribeTx(r, s.tamper), contract: SUBSCRIPTION_CONTRACT, token: "XLM (testnet)" }; },
  } as unknown as Chain;
  // The service clock runs ahead on demand, to pass its caches and the per-minute limit.
  const clock = { ahead: 0 };
  const service = new PriceGuardService(new SqliteStore(":memory:"), chain, () => now() + clock.ahead);
  let calls = 0;
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    const u = new URL(req.url!, "http://x");
    let r: Response;
    if (u.pathname === "/rpc") {
      if (JSON.parse(body).method === "sendTransaction") {
        s.sent++;
        if (s.rpc === "SUCCESS") s.subs.set(s.order!.account, { plan: s.order!.plan, expiresAt: now() + 30 * 86_400 * s.order!.periods });
        clock.ahead += 31;
        r = Response.json({ result: { status: "PENDING" } });
      } else r = Response.json({ result: { status: s.rpc } });
    } else {
      const headers = { ...(req.headers as Record<string, string>), "x-real-ip": `10.0.0.${calls++}` }; // the limit per address is not under test
      r = await handleV1(new Request(u, { method: req.method, headers, body: body || undefined }), u.pathname.slice(16).split("/"), service);
    }
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  t.after(() => http.close());
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  const cwd = mkdtempSync(join(tmpdir(), "price-guard-"));
  const seen: string[] = [];
  const cli = async (...args: string[]) => {
    let text = "";
    const exit = await main(args, { cwd, env: { PRICE_GUARD_URL: url, STELLAR_RPC_URL: `${url}/rpc` }, out: (x) => { text += x; }, settleMs: 1 });
    seen.push(text);
    return { exit, ...JSON.parse(text) };
  };
  return { s, cwd, cli, seen };
}

test("agent loop: setup, price, refusal, limit, quote, pay", async (t) => {
  const { s, cwd, cli, seen } = await setup(t);
  assert.deepEqual([(await cli("price")).code, s.sent], ["NO_KEY", 0]);
  const first = await cli("setup", "--name", "bot");
  assert.deepEqual([first.exit, first.created, first.plan], [0, true, "free"]);
  assert.equal((await cli("setup")).created, false); // safe to repeat
  const p = await cli("price");
  assert.deepEqual([p.key.from, p.key.prefix.length], [".price-guard", 23]);
  assert.deepEqual([p.exit, p.price, p.quota.remaining, p.notice], [0, "106000000000000", 4999, undefined]);

  s.status = "DIVERGENCE";
  await new Promise((r) => setTimeout(r, 2100)); // the API shares a report for 2 seconds
  const refused = await cli("price");
  assert.deepEqual([refused.exit, refused.code, "price" in refused], [3, "DIVERGENCE", false]);
  assert.match(refused.action, /^STOP/);

  const quote = await cli("buy", "--plan", "developer", "--max", "29");
  assert.deepEqual([quote.exit, quote.paid, quote.quote.total, s.sent], [0, false, 29, 0]);
  assert.equal((await cli("buy", "--plan", "team", "--max", "29", "--yes")).code, "OVER_LIMIT");
  assert.equal(s.sent, 0);
  const paid = await cli("buy", "--plan", "developer", "--max", "29", "--yes");
  assert.deepEqual([paid.exit, paid.paid, paid.active, s.sent], [0, true, true, 1]);
  assert.equal((await cli("buy", "--plan", "developer", "--max", "29", "--yes")).alreadyActive, true);
  assert.equal(s.sent, 1); // a repeated command does not pay twice

  const state = JSON.parse(readFileSync(join(cwd, ".price-guard", "state.json"), "utf8"));
  for (const secret of [state.secret, state.key.value]) assert.ok(!seen.join().includes(secret), "a secret was printed");
  assert.equal(statSync(join(cwd, ".price-guard", "state.json")).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(cwd, ".price-guard", ".gitignore"), "utf8"), "*\n");
});

test("a payment without a result blocks the next one until it is settled", async (t) => {
  const { s, cli } = await setup(t);
  await cli("setup");
  s.rpc = "NOT_FOUND";
  const buy = () => cli("buy", "--plan", "developer", "--max", "29", "--yes");
  assert.equal((await buy()).code, "PAYMENT_PENDING");
  assert.equal((await buy()).code, "PAYMENT_PENDING");
  assert.equal(s.sent, 1);
  s.rpc = "SUCCESS";
  assert.deepEqual([(await buy()).earlier, s.sent], [true, 1]);
});

test("a tampered payment is never signed", async (t) => {
  const { s, cli } = await setup(t);
  await cli("setup");
  s.tamper = { units: 10_000n * 10_000_000n };
  const r = await cli("buy", "--plan", "developer", "--max", "29", "--yes");
  assert.deepEqual([r.exit, s.sent], [1, 0]);
  assert.match(r.message, /amount.*not signed/);

  const payer = Keypair.random().publicKey();
  const order = { payer, account: payer, plan: 1, periods: 1, total: 29 };
  const want = { contract: SUBSCRIPTION_CONTRACT, payer, account: payer, planId: 1, periods: 1, maxTotal: 29 };
  assert.equal(verifyPayment(subscribeTx(order), want).total, 29);
  const other = Keypair.random().publicKey();
  const cases: [string, string][] = [
    ["contract", subscribeTx(order, { contract: "CBSBQOB6FCAWBZHLAWIAVRFYJWJLDDBX2Q2TYE5CCEXLLB2RBQVM76E4" })],
    ["function", subscribeTx(order, { fn: "transfer" })],
    ["fee", subscribeTx(order, { fee: "99000000" })],
    ["payer", subscribeTx({ ...order, payer: other })],
    ["account", subscribeTx({ ...order, account: other })],
    ["plan", subscribeTx({ ...order, plan: 3 })],
    ["plan", subscribeTx({ ...order, periods: 12 })],
  ];
  for (const [why, xdr] of cases) assert.throws(() => verifyPayment(xdr, want), new RegExp(why), why);
});

test("an API key in .env works without a setup, the empty template does not", async (t) => {
  const { cwd, cli } = await setup(t);
  await cli("setup");
  const { key } = JSON.parse(readFileSync(join(cwd, ".price-guard", "state.json"), "utf8"));
  const other = await setup(t);
  writeFileSync(join(other.cwd, ".env"), `LPG_STELLAR_KEY=paste-your-api-key-here\nSTELLAR_SECRET=ignored\n`);
  assert.equal((await other.cli("price")).code, "NO_KEY");
  writeFileSync(join(other.cwd, ".env"), `LPG_STELLAR_KEY=${key.value}\n`);
  assert.equal((await other.cli("price")).code, "INVALID_API_KEY"); // it is sent, and belongs to the other server
  writeFileSync(join(cwd, ".env"), `LPG_STELLAR_KEY=${key.value}\n`);
  const p = await cli("price");
  assert.deepEqual([p.ok, p.key], [true, { prefix: `${key.value.slice(0, 22)}…`, from: ".env" }]);
  assert.equal((await cli("status")).note, undefined);
  writeFileSync(join(cwd, ".env"), `LPG_STELLAR_KEY=lpg_stellar_test_of_someone_else\n`);
  assert.match((await cli("status")).note, /another key, from \.env/);
});

test("example creates a program that runs, and never replaces a file", async (t) => {
  const { cwd, cli } = await setup(t);
  const none = await cli("example");
  assert.deepEqual([none.ok, none.created, none.run], [true, true, ["npm install @longtokit/stellar", "npx price-guard setup", "node --env-file=.price-guard/key.env bot.mjs"]]);
  await cli("setup");
  writeFileSync(join(cwd, "bot.mjs"), "mine");
  const again = await cli("example");
  assert.deepEqual([again.created, again.run.length], [false, 2]);
  assert.equal(readFileSync(join(cwd, "bot.mjs"), "utf8"), "mine");
  writeFileSync(join(cwd, ".env"), "LPG_STELLAR_KEY=lpg_stellar_test_x\n");
  assert.equal((await cli("example")).run.at(-1), "node --env-file=.env bot.mjs");
});

test("a server that is down is named in the error", async (t) => {
  const { cli } = await setup(t);
  const r = await cli("setup", "--url", "http://127.0.0.1:9");
  assert.deepEqual([r.exit, r.code, r.message], [1, "NETWORK", "No answer from http://127.0.0.1:9"]);
  assert.match(r.action, /^Start the server/);
});

test("wrong commands exit with 2", async (t) => {
  const { cli } = await setup(t);
  for (const args of [["nope"], ["price", "A", "B"], ["buy", "--plan", "team"], ["--bogus"]]) assert.equal((await cli(...args)).exit, 2, args.join(" "));
});
