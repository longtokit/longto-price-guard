import type { Metadata } from "next";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { explorerContract, explorerTx, loadDeployment } from "../lib/config";
import { loadSubscriptionDeployment } from "../lib/service/chain";
import { CodeSamples } from "./_landing/code-samples";
import { LiveStatus } from "./_landing/live-status";
import { Simulator } from "./_landing/simulator";
import { PlansTable } from "./_site/plans-table";
import { Shell } from "./_site/shell";
import s from "./_site/site.module.css";

// Contract ids and plan state are read from deployments/ on each request.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Stellar Price Guard: check the price before you use it",
  description: "One price that several Stellar oracles agree on, or a clear refusal. API, SDK, signed alerts and on-chain billing.",
  alternates: { canonical: "/" },
};

interface DemoLog {
  at: string;
  steps: { scenario: string; guard: string; vault: string; txs: { label: string; hash: string }[] }[];
}

function loadDemoLog(): DemoLog | null {
  const path = join(process.cwd(), "deployments", "demo-log.json");
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as DemoLog) : null;
}

const STEPS = [
  ["Read every oracle", "Up to eight sources per feed. If one call fails, that source is marked invalid and the rest continue."],
  ["Put them on one scale", "Prices become 14 decimals and timestamps become seconds, whatever each oracle uses."],
  ["Drop bad readings", "Too old, more than 60 seconds in the future, zero or negative. Each source can have its own age limit."],
  ["Count what is left", "With too few fresh sources, the guard refuses."],
  ["Take the median", "One extreme reading cannot pull the middle value to itself."],
  ["Compare each one with it", "If any fresh reading is too far from the median, the guard refuses."],
];

const RESULTS = [
  ["OK", "Enough fresh sources, and they agree.", "The median price", "ok"],
  ["NOT_ENOUGH_FRESH_SOURCES", "Too many are stale, missing or invalid.", "Contract error 2, or HTTP 409", "bad"],
  ["DIVERGENCE", "At least one fresh source is too far away.", "Contract error 3, or HTTP 409", "bad"],
] as const;

const FEATURES: { title: string; lead: string; href: string; link: string; items: [string, string][] }[] = [
  {
    title: "Read a price",
    lead: "Your code gets a number it can use, or an error it has to handle.",
    href: "/document/api",
    link: "Read the API docs",
    items: [
      ["A price or a typed error", "A refusal never contains a price, so there is nothing to misuse."],
      ["A report for each oracle", "Status, price, age and distance from the median, also when the price is unsafe."],
      ["No old prices", "If Stellar cannot be read, the API answers 503. It does not serve the last known price."],
      ["Built for agents", "Claude Code, Codex and Gemini CLI can set up a key, read a price and stop on a refusal by themselves."],
    ],
  },
  {
    title: "Know when it breaks",
    lead: "Find out when a feed stops being safe, and when it recovers.",
    href: "/document/webhooks",
    link: "Set up webhooks",
    items: [
      ["Signed webhooks", "The SDK checks the signature and rejects messages older than five minutes."],
      ["Incident history", "Every recorded status change, newest first, for 1 to 365 days depending on the plan."],
      ["Catch up after downtime", "A failed delivery is tried three times. Anything you missed is in the incident list."],
    ],
  },
  {
    title: "Give your team access",
    lead: "One account, a separate key for each service, one shared quota.",
    href: "/account",
    link: "Create your first key",
    items: [
      ["Log in with a Stellar key", "Sign a one-time message. There is no email and no password."],
      ["Up to 50 API keys", "Revoke one without touching the others. Keys are stored as hashes and shown once."],
      ["Clear limits", "Usage and quota are on your account. Rate-limited calls say how long to wait."],
    ],
  },
  {
    title: "Pay on-chain",
    lead: "A treasury can pay for the account that runs the bots.",
    href: "/document/plans",
    link: "See how payment works",
    items: [
      ["Separate payer and account", "Finance signs the payment. Operations manages the keys."],
      ["No automatic renewal", "Every payment needs a signature. You prepay 1 to 12 periods of 30 days."],
      ["No custody", "Tokens go straight to the treasury, and anyone can read a plan and its expiry from the contract."],
    ],
  },
  {
    title: "Call it from a contract",
    lead: "The decision is made on Stellar, not on our server.",
    href: "/document/contract",
    link: "Use the contract",
    items: [
      ["Free for on-chain callers", "One cross-contract call, network fees only, no subscription."],
      ["Works with SEP-40 oracles", "Reflector works directly. Chainlink works through the included adapter contract."],
      ["Example vault included", "GuardedVault shows how a lending-style contract refuses to open a position."],
      ["Run your own", "Deploy the contracts and the service with your own sources and limits. MIT licence."],
    ],
  },
];

const LIMITS = [
  ["It cannot fix one bad source.", "An asset needs at least two independent oracles."],
  ["It cannot see most sources fail together.", "If they all move, the median moves too."],
  ["It will sometimes refuse.", "Decide in advance what your system does without a price."],
  ["An admin key controls the shared feeds.", "For your own sources and limits, deploy your own copy."],
];

const SCENARIOS: Record<string, string> = {
  healthy: "All fresh readings agree",
  manipulated: "One mock oracle reports +25%",
  stale: "Both mock oracles are 3 hours old",
};

export default function Landing() {
  const d = loadDeployment();
  const sub = loadSubscriptionDeployment();
  const demo = loadDemoLog();
  const feed = d?.live?.feed ?? d?.feed ?? "EURUSD_LIVE";
  const unit = sub?.tokenLabel ?? "USDC";

  return (
    <Shell action={{ href: "/dashboard", label: "Open dashboard" }}>
      <section className={s.hero}>
        <p className={s.kicker}>Price checks for bots, risk teams and agents on Stellar</p>
        <h1>Check the price before you use it.</h1>
        <p className={s.lede}>
          Stellar Price Guard compares several oracles in a smart contract. You get one price they agree on, or a
          clear refusal.
        </p>
        <div className={s.actions}>
          <a className={s.primary} href="/account">Get an API key</a>
          <a className={s.secondary} href="/dashboard">Open dashboard</a>
        </div>
        <LiveStatus />
      </section>

      <Simulator />

      <section className={s.built} aria-label="Built on">
        <p>Built on</p>
        <ul>
          <li>Soroban contracts</li>
          <li>Chainlink data feeds</li>
          <li>Reflector FX</li>
          <li>SEP-40 price feeds</li>
          <li>SEP-53 sign-in</li>
        </ul>
      </section>

      <section id="how" className={s.section}>
        <div className={s.head}>
          <h2>One check, three answers</h2>
          <p>The contract runs the same six steps every time. The API only reads the result.</p>
        </div>
        <ol className={s.steps}>
          {STEPS.map(([title, text]) => (
            <li key={title}><h3>{title}</h3><p>{text}</p></li>
          ))}
        </ol>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead><tr><th>Answer</th><th>When</th><th>What you receive</th></tr></thead>
            <tbody>
              {RESULTS.map(([code, when, get, tone]) => (
                <tr key={code}><td><code className={s[tone]}>{code}</code></td><td>{when}</td><td>{get}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={s.aside}>
          Why refuse instead of ignoring the outlier? It is a sign that something is wrong, and the guard cannot know
          what. Refusing costs a delay. A wrong price can cost the whole pool.
        </p>
      </section>

      <section id="features" className={s.section}>
        <div className={s.head}>
          <h2>Everything around the check</h2>
          <p>On-chain guards protect contracts. This one also protects the systems that run beside them.</p>
        </div>
        {FEATURES.map((f) => (
          <div className={s.feature} key={f.title}>
            <div>
              <h3>{f.title}</h3>
              <p>{f.lead}</p>
              <a href={f.href}>{f.link}</a>
            </div>
            <dl>
              {f.items.map(([t, text]) => (
                <div key={t}><dt>{t}</dt><dd>{text}</dd></div>
              ))}
            </dl>
          </div>
        ))}
      </section>

      <section id="developers" className={s.dark}>
        <div className={s.inner}>
          <div className={s.head}>
            <h2>A few lines to a safer bot</h2>
            <p>Use the TypeScript SDK, plain HTTP or a contract call. All three return the same decision.</p>
          </div>
          <CodeSamples feed={feed} />
          <p className={s.note}>Working with an AI agent? <a href="/document/agents">Give it one task and it goes through every step</a>.</p>
          <p className={s.note}>
            Install the SDK with <code>npm install @longtokit/stellar</code>. It has no dependencies. The{" "}
            <a href="/document/quickstart">quickstart</a> shows every step, and the full specification is in{" "}
            <a href="/openapi.stellar.json">openapi.stellar.json</a>.
            For complete programs, copy one of the <a href="/document/examples">code templates</a>.
          </p>
        </div>
      </section>

      {demo && (
        <section className={s.section}>
          <div className={s.head}>
            <h2>Tested by breaking it</h2>
            <p>
              A demo vault was asked to open the same position four times on Stellar testnet, on{" "}
              {new Date(demo.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}.
            </p>
          </div>
          <div className={s.scroll}>
            <table className={s.table}>
              <thead><tr><th>Situation</th><th>Guard</th><th>Vault</th><th>Transaction</th></tr></thead>
              <tbody>
                {demo.steps.map((x, i) => {
                  const open = x.txs.find((t) => t.label === "vault.open");
                  return (
                    <tr key={i}>
                      <td>{SCENARIOS[x.scenario] ?? x.scenario}</td>
                      <td><code className={x.guard === "OK" ? s.ok : s.bad}>{x.guard}</code></td>
                      <td>{open ? "Position opened" : "Refused"}</td>
                      <td>
                        {open
                          ? <a href={explorerTx(open.hash)} target="_blank" rel="noreferrer">View {open.hash.slice(0, 8)}</a>
                          : "None, nothing was submitted"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className={s.aside}>
            Real oracles cannot be broken on purpose, so this test adds two mock oracles.
            {!d?.live && " Chainlink was the only real oracle with a price in this run."}{" "}
            <a href="/dashboard">Try it yourself on the dashboard</a>
            {d && <> or <a href={explorerContract(d.guard)} target="_blank" rel="noreferrer">inspect the guard contract</a></>}.
          </p>
        </section>
      )}

      <section id="plans" className={s.section}>
        <div className={s.head}>
          <h2>Start free, pay when you grow</h2>
          <p>
            The contract is free for on-chain callers. API plans last 30 days.
            {!sub && " Only the Free plan is active here today; paid plans are not deployed yet."}
          </p>
        </div>
        <PlansTable unit={unit} />
      </section>

      <section className={`${s.section} ${s.limits}`}>
        <div className={s.head}>
          <h2>What it cannot do</h2>
          <p>
            Price Guard runs on Stellar testnet, covers one pair, EUR/USD, and has not been audited. Do not use it
            with real value.
          </p>
          <a href="/document/limits">Read all limits</a>
        </div>
        <ul>
          {LIMITS.map(([t, text]) => <li key={t}><strong>{t}</strong> {text}</li>)}
        </ul>
      </section>

      <section className={s.closing}>
        <h2>Read your first guarded price</h2>
        <p>The Free plan needs no payment and no XLM.</p>
        <div className={s.actions}>
          <a className={s.primary} href="/account">Get an API key</a>
          <a className={s.secondary} href="/document">Read the docs</a>
        </div>
      </section>
    </Shell>
  );
}
