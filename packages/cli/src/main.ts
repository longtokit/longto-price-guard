import { constants, copyFileSync, cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  DEFAULT_BASE_URL, StellarPriceGuard, StellarPriceGuardAccount, StellarPriceGuardBilling, StellarPriceGuardError, UnsafePriceError,
} from "@longtokit/stellar";
import { Keypair } from "@stellar/stellar-sdk";
import { pay, settle, SUBSCRIPTION_CONTRACT, verifyPayment } from "./payment.js";
import { dotEnv, Store, storeDir, type State } from "./store.js";

export const HELP = `price-guard: guarded prices on Stellar testnet, for AI agents

  setup [--name my-agent] [--url URL]   Create a wallet and an API key (Free plan). Safe to repeat
  price [FEED]                          One safe price, or a refusal (exit code 3)
  check [FEED]                          The report of every oracle, also when unsafe
  example                               Create bot.mjs here, a first program, and show how to start it
  status                                Plan, expiry, usage and keys
  plans                                 Plans and prices
  buy --plan NAME --max AMOUNT          Show what a plan costs. Pays only with --yes
      [--periods 1] [--for G...] [--extend] [--yes]
  fund                                  Free test XLM for the agent's wallet
  revoke KEY_ID                         Revoke an API key
  skill                                 Install the instructions for Claude Code, Codex and Gemini CLI here

Output is JSON. Exit codes: 0 done, 1 error, 2 wrong command, 3 price refused, 4 plan or quota limit.
Secrets stay in .price-guard/ and are never printed. To start a program with the key:
  node --env-file=.price-guard/key.env bot.mjs     (create bot.mjs with: price-guard example)

LPG_STELLAR_KEY and PRICE_GUARD_URL are also read from .env in this folder.

Environment: PRICE_GUARD_URL, PRICE_GUARD_HOME, STELLAR_SECRET, LPG_STELLAR_KEY, STELLAR_RPC_URL,
  PRICE_GUARD_CONTRACT (only for your own deployment)`;

const FEED = "EURUSD_LIVE";
const RPC = "https://soroban-testnet.stellar.org";
const explorer = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
const iso = (secs: number | null) => (secs === null ? null : new Date(secs * 1000).toISOString());

/** A problem the caller can solve. `action` tells an agent what to do next. */
class Problem extends Error {
  constructor(message: string, readonly code: string, readonly action: string, readonly exit = 1, readonly details: object = {}) {
    super(message);
  }
}

export interface Io { cwd: string; env: Record<string, string | undefined>; out(text: string): void; settleMs?: number }

export async function main(argv: string[], io: Io): Promise<number> {
  const file = dotEnv(io.cwd);
  const fromFile = !io.env.LPG_STELLAR_KEY && !!file.LPG_STELLAR_KEY;
  io = { ...io, env: { ...file, ...io.env } };
  const print = (x: object) => io.out(JSON.stringify(x, null, 2));
  let url = "";
  let reader: StellarPriceGuard | undefined;
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
          name: { type: "string" }, url: { type: "string" }, plan: { type: "string" }, periods: { type: "string" }, max: { type: "string" },
          for: { type: "string" }, yes: { type: "boolean" }, extend: { type: "boolean" }, help: { type: "boolean", short: "h" },
        },
      });
    } catch (e) {
      throw new Problem((e as Error).message, "USAGE", "Run price-guard --help", 2);
    }
    const { values: o, positionals: [command, arg, ...rest] } = parsed;
    if (!command || o.help) {
      io.out(HELP);
      return command || o.help ? 0 : 2;
    }
    if (rest.length) throw new Problem(`Unexpected argument: ${rest[0]}`, "USAGE", "Run price-guard --help", 2);
    const run = new Agent(io, o.url, fromFile);
    url = run.url;
    switch (command) {
      case "setup": print(await run.setup(o.name ?? "agent")); return 0;
      case "price": reader = run.guard(); print({ ok: true, ...(await reader.getPrice(arg ?? FEED)), key: run.keyInUse(), ...quotaNote(reader) }); return 0;
      case "check": reader = run.guard(); print({ ok: true, ...(await reader.check(arg ?? FEED)), key: run.keyInUse(), ...quotaNote(reader) }); return 0;
      case "example": print(run.example()); return 0;
      case "status": print(await run.status()); return 0;
      case "plans": print({ ok: true, plans: await new StellarPriceGuardBilling({ baseUrl: run.url }).plans() }); return 0;
      case "buy": print(await run.buy(o)); return 0;
      case "fund": print(await run.fund()); return 0;
      case "revoke": print(await run.revoke(arg)); return 0;
      case "skill": print(installSkill(io.cwd)); return 0;
      default: throw new Problem(`Unknown command: ${command}`, "USAGE", "Run price-guard --help", 2);
    }
  } catch (e) {
    const { exit, ...body } = explain(e, url);
    print({ ok: false, ...body, ...quotaNote(reader) });
    return exit;
  }
}

/** Calls left this month, and a warning for the user once 80% are used. */
function quotaNote(guard?: StellarPriceGuard) {
  const q = guard?.quota;
  if (!q) return {};
  const quota = { limit: q.limit, remaining: q.remaining, resetsAt: iso(q.resetAt) };
  if (q.remaining > q.limit * 0.2) return { quota };
  return { quota, notice: `Tell your user: ${q.remaining} of ${q.limit} calls are left until ${quota.resetsAt}. Call less often, or ask them about a bigger plan. Do not buy without their yes.` };
}

/** Every failure as a code and a next step. */
function explain(e: unknown, url: string): { exit: number; code: string; message: string; action: string } {
  if (e instanceof Problem) return { exit: e.exit, code: e.code, message: e.message, action: e.action, ...e.details };
  if (e instanceof UnsafePriceError) {
    return { exit: 3, code: e.code, message: e.message, action: "STOP. Do not act on this feed and do not use a price from another source. Try again later." };
  }
  if (e instanceof StellarPriceGuardError && e.code === "NETWORK") {
    const local = /^https?:\/\/(localhost|127\.|\[::1\])/.test(url);
    return {
      exit: 1, code: e.code, message: `No answer from ${url}`,
      action: local ? "Start the server (npm start in the LongtoPriceGuard folder), then try again" : "Check the network permission of your sandbox and the URL, then try again",
    };
  }
  if (e instanceof StellarPriceGuardError) {
    const actions: Record<string, [number, string]> = {
      INVALID_API_KEY: [1, "Run price-guard setup"],
      KEY_LIMIT: [4, "Revoke an unused key (price-guard status lists them), or ask your user to approve a bigger plan"],
      QUOTA_EXCEEDED: [4, "Wait for the next month (UTC), or ask your user to approve a bigger plan"],
      RATE_LIMITED: [4, "Wait for retryAfter seconds, then try again"],
      CHAIN_UNAVAILABLE: [1, "Stellar cannot be read. Treat it as no price, and try again later"],
      CHECKOUT_FAILED: [1, "The wallet probably has too little XLM. Run price-guard fund, then try again"],
    };
    const [exit, action] = actions[e.code] ?? [1, "Read the message and fix the request"];
    return { exit, code: e.code, message: e.message, action, ...e.details };
  }
  return { exit: 1, code: "FAILED", message: (e as Error).message, action: "Read the message" };
}

class Agent {
  private readonly store: Store;
  private state: State | null;
  readonly url: string;

  constructor(private readonly io: Io, url?: string, private readonly keyFromFile = false) {
    this.store = new Store(storeDir(io.cwd, io.env.PRICE_GUARD_HOME));
    this.state = this.store.read();
    this.url = (url ?? io.env.PRICE_GUARD_URL ?? this.state?.url ?? DEFAULT_BASE_URL).replace(/\/$/, "");
  }

  private save(change: Partial<State>) {
    this.state = { ...(this.state ?? { url: this.url }), ...change };
    this.store.write(this.state);
  }

  private wallet(): Keypair {
    const secret = this.io.env.STELLAR_SECRET ?? this.state?.secret;
    if (!secret) throw new Problem("There is no wallet yet", "NO_WALLET", "Run price-guard setup");
    try {
      return Keypair.fromSecret(secret);
    } catch {
      throw new Problem("The wallet secret is not valid", "BAD_SECRET", "Check STELLAR_SECRET"); // never echo it
    }
  }

  private login() {
    const me = this.wallet();
    return StellarPriceGuardAccount.login({
      baseUrl: this.url,
      account: me.publicKey(),
      signMessage: (m) => Buffer.from(me.signMessage(m)).toString("base64"),
    });
  }

  /** Which key a call uses. The prefix is the one shown on the API keys page; the rest stays secret. */
  keyInUse() {
    const env = this.io.env.LPG_STELLAR_KEY;
    const value = env ?? this.state?.key?.value ?? "";
    return { prefix: `${value.slice(0, 22)}…`, from: !env ? ".price-guard" : this.keyFromFile ? ".env" : "environment" };
  }

  guard() {
    // A stored key belongs to the server that made it: never send it to another one.
    const apiKey = this.io.env.LPG_STELLAR_KEY ?? (this.state?.url === this.url ? this.state.key?.value : undefined);
    if (!apiKey) throw new Problem(`There is no API key for ${this.url} yet`, "NO_KEY", "Put LPG_STELLAR_KEY in .env, or run price-guard setup");
    return new StellarPriceGuard({ baseUrl: this.url, apiKey });
  }

  async setup(name: string) {
    if (!this.io.env.STELLAR_SECRET && !this.state?.secret) this.save({ secret: Keypair.random().secret() });
    if (this.state?.url !== this.url) this.save({ url: this.url, key: undefined, pending: undefined });
    const account = await this.login();
    const keys = await account.keys();
    let created = false;
    if (!this.state!.key || !keys.some((k) => k.id === this.state!.key!.id)) {
      const k = await account.createKey(name);
      this.save({ key: { id: k.id, name: k.name, value: k.key } });
      created = true;
    }
    const info = await account.info();
    return {
      ok: true, created, account: info.account, plan: info.plan.slug, keyId: this.state!.key!.id,
      limits: { callsPerMonth: info.plan.callsPerMonth, callsPerMinute: info.plan.callsPerMinute },
      savedIn: this.store.dir, next: `price-guard price ${FEED}`,
    };
  }

  /** Writes bot.mjs, never over an existing file, and says how to start it with the key this folder has. */
  example() {
    let created = true;
    try {
      copyFileSync(fileURLToPath(new URL("../template/bot.mjs", import.meta.url)), join(this.io.cwd, "bot.mjs"), constants.COPYFILE_EXCL);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      created = false;
    }
    const steps: string[] = [];
    if (!sdkInstalled(this.io.cwd)) steps.push("npm install @longtokit/stellar");
    const env = this.io.env.LPG_STELLAR_KEY;
    if (!env && !this.state?.key) steps.push("npx price-guard setup");
    const file = this.keyFromFile ? ".env" : relative(this.io.cwd, join(this.store.dir, "key.env"));
    steps.push(env && !this.keyFromFile ? "node bot.mjs" : `node "--env-file=${file}" bot.mjs`.replace(/"(\S+)"/, "$1"));
    return {
      ok: true, created, file: "bot.mjs",
      ...(created ? {} : { note: "bot.mjs was already here and was not changed" }),
      run: steps,
    };
  }

  async status() {
    const account = await this.login();
    const [info, keys] = [await account.info(), await account.keys()];
    return {
      ok: true, account: info.account, plan: info.plan.slug, expiresAt: iso(info.expiresAt), usage: info.usage,
      keys: keys.map((k) => ({ id: k.id, name: k.name, inUse: this.io.env.LPG_STELLAR_KEY ? this.io.env.LPG_STELLAR_KEY.startsWith(k.prefix) : k.id === this.state?.key?.id })),
      ...(this.io.env.LPG_STELLAR_KEY && !keys.some((k) => this.io.env.LPG_STELLAR_KEY!.startsWith(k.prefix))
        ? { note: `price and check use another key, from ${this.keyInUse().from}. Its calls are counted on the account that created it, not on this one` }
        : {}),
    };
  }

  async revoke(id?: string) {
    if (!id) throw new Problem("Which key?", "USAGE", "price-guard status lists the key ids", 2);
    await (await this.login()).revokeKey(id);
    if (this.state?.key?.id === id) this.save({ key: undefined });
    return { ok: true, revoked: id };
  }

  async fund() {
    const account = this.wallet().publicKey();
    const r = await fetch(`https://friendbot.stellar.org/?addr=${account}`);
    if (r.ok) return { ok: true, account, funded: true };
    const text = await r.text();
    if (/already|exist/i.test(text)) return { ok: true, account, funded: false, note: "This wallet was funded before" };
    throw new Problem(`Friendbot answered ${r.status}`, "FUND_FAILED", "Try again in a minute");
  }

  async buy(o: { plan?: string; periods?: string; max?: string; for?: string; yes?: boolean; extend?: boolean }) {
    const max = Number(o.max);
    const periods = Number(o.periods ?? 1);
    if (!o.plan || !(max > 0)) throw new Problem("--plan and --max are required", "USAGE", "Example: price-guard buy --plan developer --max 29", 2);
    const me = this.wallet();
    const payer = me.publicKey();
    const account = o.for ?? payer;
    const server = this.io.env.STELLAR_RPC_URL ?? RPC;
    const billing = new StellarPriceGuardBilling({ baseUrl: this.url });
    const plan = (await billing.plans()).find((p) => p.slug === o.plan);
    if (!plan || plan.price === 0) throw new Problem("--plan must be developer, team or enterprise", "USAGE", "Run price-guard plans", 2);

    // An earlier payment without a result must be settled first, so that a retry cannot pay twice.
    if (this.state?.pending) {
      const { hash, at } = this.state.pending;
      const result = await settle(server, hash, 2, this.io.settleMs);
      if (result === "unknown" && Date.now() - at < 600_000) {
        throw new Problem("An earlier payment has no result yet", "PAYMENT_PENDING", "Do not pay again. Run the same command in a few minutes", 1, { transaction: explorer(hash) });
      }
      this.save({ pending: undefined });
      if (result === "paid") return { ok: true, paid: true, earlier: true, transaction: explorer(hash), next: "price-guard status" };
    }

    const before = account === payer ? await (await this.login()).info() : null;
    if (before?.plan.slug === plan.slug && !o.extend) {
      return { ok: true, paid: false, alreadyActive: true, plan: plan.slug, expiresAt: iso(before.expiresAt), note: "Add --extend to buy more time" };
    }

    const c = await billing.checkout({ payer, account, plan: plan.slug, periods });
    if (c.needsAccountSignature) throw new Problem("That account is on another active plan, so only its owner can change it", "NOT_ALLOWED", "Pay from that account");
    if (c.total > max) throw new Problem(`This costs ${c.total} ${c.token}, more than --max ${max}`, "OVER_LIMIT", "Ask your user before raising --max", 4, { total: c.total });
    const contract = this.io.env.PRICE_GUARD_CONTRACT ?? SUBSCRIPTION_CONTRACT;
    const { tx, total } = verifyPayment(c.xdr, { contract, payer, account, planId: plan.id, periods, maxTotal: max });
    const quote = { plan: plan.slug, days: periods * 30, total, token: c.token, payer, account, contract };
    if (!o.yes) return { ok: true, paid: false, quote, next: "Show this to your user. If they agree, run the same command with --yes. Payments cannot be refunded." };

    let hash = "";
    const result = await pay(server, tx, me, (h) => {
      hash = h;
      this.save({ pending: { hash: h, at: Date.now() } });
    }, this.io.settleMs);
    if (result === "unknown") {
      throw new Problem("The payment was sent, but has no result yet", "PAYMENT_PENDING", "Do not pay again. Run the same command in a few minutes", 1, { transaction: explorer(hash) });
    }
    this.save({ pending: undefined });
    if (result === "failed") throw new Problem("Stellar did not accept the payment, so the plan was not bought", "PAYMENT_FAILED", "Run price-guard fund if the wallet is empty, then try again");
    const paid = { ok: true, paid: true, ...quote, transaction: explorer(hash) };
    if (!before) return { ...paid, note: "That account can now log in and create its keys" };

    // The API remembers a subscription for up to 30 seconds.
    for (let i = 0; i < 15; i++) {
      const now = await (await this.login()).info();
      if (now.plan.slug === plan.slug && now.expiresAt !== before.expiresAt) return { ...paid, active: true, expiresAt: iso(now.expiresAt) };
      await new Promise((r) => setTimeout(r, this.io.settleMs ?? 3000));
    }
    return { ...paid, active: false, note: "Paid. The plan can take a minute to appear: price-guard status" };
  }
}

/** Looks where Node looks: node_modules in this folder or above it. */
function sdkInstalled(dir: string): boolean {
  if (existsSync(join(dir, "node_modules", "@longtokit", "stellar", "package.json"))) return true;
  return dirname(dir) !== dir && sdkInstalled(dirname(dir));
}

/** Claude Code reads .claude/skills; Codex and Gemini CLI read .agents/skills. */
function installSkill(cwd: string) {
  const from = fileURLToPath(new URL("../skill/SKILL.md", import.meta.url));
  const files = [".claude", ".agents"].map((d) => {
    const dir = join(cwd, d, "skills", "stellar-price-guard");
    mkdirSync(dir, { recursive: true });
    cpSync(from, join(dir, "SKILL.md"));
    return join(d, "skills", "stellar-price-guard", "SKILL.md");
  });
  return { ok: true, files, next: "Restart your agent, then ask it to use stellar-price-guard" };
}
