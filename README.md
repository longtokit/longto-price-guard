<picture>
  <source media="(prefers-color-scheme: dark)" srcset="public/brand/logo-on-dark.svg">
  <img src="public/brand/logo.svg" alt="Stellar Price Guard" height="48">
</picture>

# LongToKit Stellar Price Guard

**Price checks for everything outside the contract.**

On-chain price guards protect contracts. The bots, risk desks and AI agents around a protocol often read one price from one API and act on it. Stellar Price Guard gives them the same protection: one price that several Stellar oracles agree on, or a clear refusal.

| You get | What it does |
|---|---|
| **A price or a typed error** | `getPrice()` returns the agreed price, or throws `DIVERGENCE` / `NOT_ENOUGH_FRESH_SOURCES`. A refusal never contains a number to misuse |
| **Alerts** | Signed webhooks when a feed starts or stops being safe, and a history of every change |
| **Team access** | One account, many API keys, one shared quota. Each key can be revoked alone |
| **On-chain billing** | A treasury prepays for the account that manages the keys. Anyone can verify the subscription on Stellar |
| **The check itself, on-chain** | The decision is made by a Soroban contract, not by our server. Other contracts can call it for free |

**Who it is for:** teams that run liquidation bots, market makers, treasuries or agents on Stellar and need to know when *not* to trust a price. Contract developers can use the guard directly.

**What is not new here:** multi-oracle medians exist on Stellar, including other projects in this hackathon, and so do on-chain subscriptions. Our contribution is the layer that brings an on-chain guard to off-chain teams.

**Docs:** [`content/guide`](content/guide/index.md), served by the app at [stellar.longtokit.xyz/document](https://stellar.longtokit.xyz/document).

> Built for **Stellar Hacks: Full Orbit** (Dec 14–29, 2026). All code in this repo was written during the hackathon. The idea of "price sanity rails" comes from [LongToKit](https://github.com/longtokit/longtokit), our token-safety toolkit for Solana and Base (with an Ethereum Sepolia module); none of its code is used here.

## Try it

```bash
npm install
npm test                # service, SDK and storage tests, no network needed
npm run dev             # http://localhost:3000/dashboard, reads the contracts already on testnet
```

The dashboard (`/dashboard`) shows two feeds:

| Feed | Sources | Use it for |
|---|---|---|
| `EURUSD_LIVE` | Chainlink EURC/USD and Reflector FX, both real testnet oracles | The API and SDK |
| `EURUSD` | The same two plus two mocks | Breaking an oracle on purpose and watching the demo vault refuse |

## The check

The `price_guard` contract, for each feed:

1. reads up to 8 SEP-40 oracles, such as Reflector. Chainlink is not SEP-40, so it is read through our adapter contract
2. converts every reading to 14 decimals and seconds
3. ignores readings that are too old, in the future, zero or negative, or from an oracle that errors. Each source can have its own age limit
4. needs at least `min_sources` fresh readings
5. takes the median, and refuses if any fresh reading is more than `max_deviation_bps` away

`get_price(feed)` returns the price or an error. `check(feed)` returns the full report per source.

## What is in the repo

```
contracts/                 Soroban workspace (Rust, soroban-sdk 30)
  price-guard/             the guard: set_feed, check, get_price  (+11 unit tests)
  guarded-vault/           demo consumer: a lending-style vault that refuses to open
                           a position when the guard rejects the price (+4 tests)
  chainlink-adapter/       SEP-40 wrapper around Chainlink's DataFeedsProxy: maps an asset key to a
                           32-byte data_id and calls latest_round(data_id, 18)  (+3 tests)
  subscription/            prepaid plans for the hosted API; the payer can differ from the account  (+9 tests)
  mock-oracle/             SEP-40 mock with admin set_price, used to force stale /
                           manipulated cases on testnet (real oracles are read-only)
app/                       Next.js 16 landing page (/) + API routes (TypeScript)
  account                  sign in with a wallet, API keys, on-chain payment
  dashboard                live feeds, and the sandbox where you break an oracle
  api/stellar/check        GET  live guard report as JSON (free, read-only)
  api/stellar/scenario     POST move the mock oracles: healthy | stale | manipulated
  api/stellar/open         POST GuardedVault.open() for the demo account
  api/v1/stellar/*         hosted API: login, keys, quotas, guarded price, incidents (public/openapi.stellar.json)
  api/stellar/cron/watch   one alert check, for hosting without background processes
  pricing                  plans page
  document                 the docs site
lib/                       Stellar JS SDK helpers (read via simulation, invoke + poll), XDR builders
lib/service/               hosted service: entitlement from chain, API keys, quotas, webhooks (SQLite or Redis)
packages/sdk/              TypeScript SDK, no dependencies (@longtokit/stellar)
packages/cli/              price-guard command and skill for AI agents (@longtokit/stellar-cli)
tests/                     service + SDK tests, Stellar faked (npm test)
content/guide/             source of /document
scripts/deploy.sh          build + deploy all contracts to testnet, then run setup
scripts/setup.ts           write deployments/testnet.json, configure the feed, seed mocks
scripts/demo.ts            end-to-end run on testnet with explorer links
scripts/deploy-subscription.sh  deploy the subscription contract and publish the plans
scripts/demo-subscription.ts    pay on-chain -> log in -> API key -> guarded price through the SDK
scripts/watch.ts           alert worker: stores incidents, sends signed webhooks
scripts/refeed.ts          set both feeds on a deployed guard, after checking the real oracles
scripts/evidence.ts        copy deployments/*.json into this README
scripts/chainlink.ts       read Chainlink testnet feeds straight from the proxy (npm run chainlink)
```

## How it works

```
                 ┌───────────────────────┐
 Chainlink    ──►│                       │
 Reflector FX ──►│  price_guard          │── get_price("EURUSD") ──► GuardedVault.open()
 Mock A / B   ──►│  stale? future? <=0?  │                            (or your protocol)
 other SEP-40 ──►│  min_sources, median  │── check("EURUSD") ──────► dashboard / agents
 (optional)      │  max deviation        │
                 └───────────────────────┘
```

| Guard status | When | `get_price` |
|---|---|---|
| `Ok` | ≥ `min_sources` fresh readings, all within `max_deviation_bps` of the median | returns `{price, decimals: 14, timestamp, sources_used}` |
| `NotEnoughFreshSources` | too many sources stale / missing / invalid | error `#2` |
| `Divergence` | a fresh reading is too far from the median (marked `Outlier`) | error `#3` |

Per-source statuses in `check`: `Ok`, `Stale`, `Missing`, `Invalid`, `Outlier`. A broken oracle (call fails) is marked `Invalid` and cannot take the guard down (`try_` cross-contract calls). Millisecond timestamps are detected and converted.

`GuardedVault` re-throws guard failures as its own errors: `#12` prices stale, `#13` oracles disagree, `#11` guard unavailable.

## How to run

Requirements: **Node ≥ 22.13** (built-in SQLite), **Rust** with the `wasm32v1-none` target, **Stellar CLI 30.x** (`stellar --version`). Versions used: Soroban Rust SDK 30, JS SDK 17.4+, Protocol 30 testnet.

```bash
npm install
npm run test:contracts     # 27 Rust unit tests (no network needed)
npm run chainlink          # optional: read Chainlink EURC/USD + BTC/USD on testnet
npm run deploy             # creates + funds a testnet account, builds and deploys 4 contracts,
                           # configures EURUSD_LIVE (Chainlink + Reflector FX) and the EURUSD sandbox (+ 2 mocks),
                           # seeds the mocks from the live Chainlink price
npm run demo               # healthy -> vault opens; manipulated -> blocked; stale -> blocked
npm run dev                # dashboard on http://localhost:3000/dashboard

# hosted API and subscriptions
npm test                   # 31 service, SDK, CLI and storage tests (no network needed)
npm run deploy:subscription  # after `npm run deploy`: deploys the subscription contract + 3 paid plans
npm run demo:subscription  # treasury pays for an org on-chain; the org gets a key and a guarded price
npm run watch              # alert worker (optional)

# or, on contracts that are already deployed, everything that needs testnet in one go:
npm run finish:testnet     # feeds, guard demo, subscription contract and demo, evidence below
```

`npm run deploy` writes the public contract IDs to `deployments/testnet.json` and the **testnet** demo secret to `.env.local` (git-ignored). Environment variables (all optional except what deploy writes):

| Variable | Default | Meaning |
|---|---|---|
| `DEMO_SECRET` | written by deploy | testnet account that administers the mocks and acts as the vault user |
| `STELLAR_RPC_URL` | `https://soroban-testnet.stellar.org` | RPC endpoint |
| `EXTRA_SOURCES` | – | more SEP-40 oracles for both feeds, e.g. `CXXXX:EUR,CYYYY:EUR` |
| `MAX_AGE_SECS` / `MAX_DEVIATION_BPS` / `MIN_SOURCES` | `900` / `200` / `3` | sandbox feed; the live feed is in `lib/feeds.ts` |
| `LTV_BPS` | `5000` | vault loan-to-value |
| `CHAINLINK_FEED` / `CHAINLINK_DATA_ID` | `EURC/USD` / built-in id | Chainlink feed read through the adapter |
| `CHAINLINK_MAX_AGE_SECS` | `90000` | staleness limit for the Chainlink source |

### Using the guard from your own contract

```rust
#[contractclient(name = "PriceGuardClient")]
pub trait PriceGuardInterface { fn get_price(env: Env, feed: Symbol) -> GuardedPrice; }

let p = PriceGuardClient::new(&env, &guard_id).get_price(&Symbol::new(&env, "EURUSD"));
// p.price has 14 decimals; the call fails if the price is not safe
```

## Hosted API, SDK and subscriptions

The contract stays free and open for on-chain callers. Off-chain users (bots, risk engines, dashboards, agents) can subscribe to a hosted API that adds API keys, quotas, incident history and signed alerts.

```ts
import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar"; // npm install @longtokit/stellar

const guard = new StellarPriceGuard({
  baseUrl: "http://localhost:3000", // default: https://stellar.longtokit.xyz
  apiKey: process.env.LPG_STELLAR_KEY!,
});
try {
  const { price, decimals } = await guard.getPrice("EURUSD_LIVE"); // integer string, 14 decimals
} catch (e) {
  if (e instanceof UnsafePriceError) pauseTrading(e.code); // DIVERGENCE | NOT_ENOUGH_FRESH_SOURCES
}
```

| Plan (30 days) | Price | API keys | Calls / month | Calls / minute | Webhooks | Incident history |
|---|---|---|---|---|---|---|
| Free | 0 | 1 | 5,000 | 10 | – | 1 day |
| Developer (individuals) | 29 | 2 | 200,000 | 120 | 1 | 30 days |
| Team (protocols) | 199 | 10 | 2,000,000 | 600 | 10 | 90 days |
| Enterprise (organisations) | 999 | 50 | 20,000,000 | 3,000 | 50 | 365 days |

- **The chain is in the name.** Every route is under `/api/v1/stellar/`, keys start with `lpg_stellar_`, SDK classes start with `StellarPriceGuard`. LongToKit serves other chains too, so names never clash.
- **Access is decided on-chain.** The service reads `subscription(account)`; anyone can verify who paid and until when. `payer` and `account` are separate, so an organisation's treasury can pay while another account manages the keys.
- **No passwords.** Accounts log in by signing a one-time message with their Stellar key (SEP-53).
- **Non-custodial and prepaid.** Tokens go straight to the treasury; there is no automatic renewal. `max_total` protects the payer from a price change.
- **Fails closed.** If the guard refuses, `/price` answers 409 without a price. If Stellar can't be read, it answers 503, never an old price.

Prices are in whole units of the payment token. On testnet the default token is test XLM, so anyone can run the demo; `SUB_TOKEN=usdc` uses Circle's testnet USDC. The contract ID and the demo payment are written to `deployments/subscription.testnet.json` and `deployments/subscription-demo-log.json` by the two commands above; if those files are missing, the contract has not been deployed yet and every account is on Free.

## Testnet deployment

<!-- evidence:start -->
| Contract | ID |
|---|---|
| price_guard | [`CBSBQOB6FCAWBZHLAWIAVRFYJWJLDDBX2Q2TYE5CCEXLLB2RBQVM76E4`](https://stellar.expert/explorer/testnet/contract/CBSBQOB6FCAWBZHLAWIAVRFYJWJLDDBX2Q2TYE5CCEXLLB2RBQVM76E4) |
| guarded_vault | [`CB3LMSC3MVZLPU74E5NDVHUZCTTVJOK2YFVRDG564ECEDWDVPNEZYT6C`](https://stellar.expert/explorer/testnet/contract/CB3LMSC3MVZLPU74E5NDVHUZCTTVJOK2YFVRDG564ECEDWDVPNEZYT6C) |
| chainlink_adapter | [`CA2MIJK5RXBIJEWNYS7E7PG4633UHKC7CJWVXSWWXINGUT7G3W4ACI2N`](https://stellar.expert/explorer/testnet/contract/CA2MIJK5RXBIJEWNYS7E7PG4633UHKC7CJWVXSWWXINGUT7G3W4ACI2N) |
| subscription | [`CB4TWOU7EKTDXVR33VZKJWUHBHF4XI3H4OZD2RV3JE2TDS5GJVTW47F5`](https://stellar.expert/explorer/testnet/contract/CB4TWOU7EKTDXVR33VZKJWUHBHF4XI3H4OZD2RV3JE2TDS5GJVTW47F5) |
| mock_oracle A (14 dec) | [`CDMDTQNNCJMPYUKJZZVXHIUQH6LUGD2PNJS6AB6WBDRY3KSZRO7CHBUZ`](https://stellar.expert/explorer/testnet/contract/CDMDTQNNCJMPYUKJZZVXHIUQH6LUGD2PNJS6AB6WBDRY3KSZRO7CHBUZ) |
| mock_oracle B (7 dec) | [`CDRT4RQ4PG3VLPNXH7XXZ6BSAIXHKFBRQJZMOSF62MEMXSZ7P3HHN5DI`](https://stellar.expert/explorer/testnet/contract/CDRT4RQ4PG3VLPNXH7XXZ6BSAIXHKFBRQJZMOSF62MEMXSZ7P3HHN5DI) |
| Chainlink DataFeedsProxy (real) | [`CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4`](https://stellar.expert/explorer/testnet/contract/CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4) |
| Reflector FX (real) | [`CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W`](https://stellar.expert/explorer/testnet/contract/CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W) |

Feeds: `EURUSD` with 4 sources [`deca6af3…`](https://stellar.expert/explorer/testnet/tx/deca6af309fc18da73e679d2c0185d455eaf2775ba373c86a0051f64137f09e3) · `EURUSD_LIVE` with 2 sources [`e0e1ce1b…`](https://stellar.expert/explorer/testnet/tx/e0e1ce1bca2d32092eab46781f84eab93b4dc1801a9247ec3fa5bce7b8a5a587)

`npm run demo` on 2026-12-30, vault asked to open a 1000 EUR position each time:

| Step | Readings | Guard | Vault | Transactions |
|---|---|---|---|---|
| healthy | Chainlink EURC/USD: OK 1.06008<br>Reflector FX: OK 1.06008<br>Mock oracle A: OK 1.06008<br>Mock oracle B: OK 1.06114 | `OK` | opened: max borrow 530.0393119 at 1.06007862390879 | [`f72a4145…`](https://stellar.expert/explorer/testnet/tx/f72a4145ca078a6c9f04c2f459620229e8b11eab537b44f103f3c06145007eb3) [`1711e4c0…`](https://stellar.expert/explorer/testnet/tx/1711e4c05935a1acdc7c5c0d50ad830d8e8c630e9f31968c01e601c2d3f995f9) [`62f88c3e…`](https://stellar.expert/explorer/testnet/tx/62f88c3eb93c022f88acd629d118625d8a3cd52284764ee05ed71f149e6e00ac) |
| manipulated | Chainlink EURC/USD: OK 1.06008<br>Reflector FX: OK 1.06008<br>Mock oracle A: OK 1.06008<br>Mock oracle B: OUTLIER 1.32510 | `DIVERGENCE` | refused (#13): Blocked: oracles disagree (possible manipulation) | [`b8c6ca3f…`](https://stellar.expert/explorer/testnet/tx/b8c6ca3f4f0bceb73e4bab214229d3f14cb6917b6c8a31f1d2d1b3109f60ec9b) [`3abb8e63…`](https://stellar.expert/explorer/testnet/tx/3abb8e63151c61173efe67956c73334f74141cbad9b1d07260c75fe468273b18) |
| stale | Chainlink EURC/USD: OK 1.06008<br>Reflector FX: OK 1.06008<br>Mock oracle A: STALE 1.06008<br>Mock oracle B: STALE 1.06008 | `NOT_ENOUGH_FRESH_SOURCES` | refused (#12): Blocked: prices are stale (not enough fresh oracles) | [`a3d9d706…`](https://stellar.expert/explorer/testnet/tx/a3d9d70626836114b282fcbeeae92bc627e830a6df491c2abdd3ad938a9424cb) [`6564ec4c…`](https://stellar.expert/explorer/testnet/tx/6564ec4c11cd46bba9ccf37ef6e889316fe75ac4b88c27e1ba408a39b7466de9) |
| healthy | Chainlink EURC/USD: OK 1.06008<br>Reflector FX: OK 1.06008<br>Mock oracle A: OK 1.06008<br>Mock oracle B: OK 1.06114 | `OK` | opened: max borrow 530.0393119 at 1.06007862390879 | [`1cb7a662…`](https://stellar.expert/explorer/testnet/tx/1cb7a6629ceb32377e09e92bcbaf4a8612a1911556ff393bc26fe4ca53a2de9d) [`eeaf3aa6…`](https://stellar.expert/explorer/testnet/tx/eeaf3aa6ffdeae7f114ea992f108c5eb3b20426966c7d13bf2c5dc2610a99a6a) [`e5958c2f…`](https://stellar.expert/explorer/testnet/tx/e5958c2fe59a53ff303bda3b293514a2919cb9a2fa84797753903f587d0ce7e2) |

Refused calls fail in simulation, so they have no transaction hash: the unsafe action is never submitted. Run `npm run demo` to repeat them.

Subscription: a treasury paid for another account's team plan [`9f8bae0f…`](https://stellar.expert/explorer/testnet/tx/9f8bae0f502f8541495c878f178181109cd3298bf0a3b23b7d4bff3ca903b919). The account then created an API key and read a price: EURUSD_LIVE = 1.06007862390879 from 2 oracles.
<!-- evidence:end -->

## Honest limits

- **Testnet only, not audited.** Do not use with real value.
- **Mocks are only in the sandbox feed.** We cannot make a real oracle stale or wrong on purpose, so `EURUSD` adds two mock oracles (14 and 7 decimals) for the failure paths. `EURUSD_LIVE` has no mocks. The sandbox needs 3 fresh sources, so it refuses about 15 minutes after the mocks were last updated: choose **Healthy** to refresh them.
- **The live feed has two sources.** With two, the guard can tell that they disagree, not which one is wrong, so it refuses and marks both as outliers. With three or more, the median isolates the bad one, as the sandbox shows.
- **Chainlink uses EURC/USD, not EUR/USD.** Chainlink has no EUR/USD feed on Stellar; the EURC stablecoin tracks the euro closely, so it is used as the euro reference. The proxy (`CBUF6IAD…K6O4` on testnet) and data_id are configurable (`CHAINLINK_PROXY`, `CHAINLINK_FEED`, `CHAINLINK_DATA_ID`). Chainlink pushes on a 0.5% move or every 24 h, so its source gets a 25 h staleness limit. RedStone's testnet contracts are not SEP-40, so they would need an adapter like the Chainlink one; Pyth is not supported either.
- **Demo signing is server-side.** The dashboard's buttons sign with the testnet demo key from `.env.local`, so judges don't need a wallet. Only the API keys page (`/account`) connects to one: the visitor's own, through Varial (formerly Freighter).
- **GuardedVault is accounting only.** It records positions but moves no tokens; it exists to show how a protocol consumes the guard.
- **The hosted API is an MVP.** One currency pair and no SLA. It stores data in SQLite on one server, or in Upstash Redis on serverless hosting. Limits are per account and a Stellar account is free to create; the per-IP limit on open endpoints is counted per server instance, so it slows abuse down but does not stop it. Webhook secrets are stored in plain text because they are needed for signing. A new payment can take 30 seconds to show up (cache).
- A simple median (with the 2-source case averaged) is used. Weighting sources or a TWAP is out of scope.

## Packages and releases

| Package | What it is | npm |
|---|---|---|
| `@longtokit/stellar` | TypeScript SDK | [npmjs.com](https://www.npmjs.com/package/@longtokit/stellar) |
| `@longtokit/stellar-cli` | `price-guard` command and skill for AI agents | [npmjs.com](https://www.npmjs.com/package/@longtokit/stellar-cli) |

Install from npm. GitHub Packages has the same versions, but needs a GitHub token even to install. Changes are in [CHANGELOG.md](CHANGELOG.md) and on the [releases page](https://github.com/longtokit/longto-price-guard/releases).

To release: raise the version of both packages, add a section to `CHANGELOG.md`, publish to npm, then push a tag such as `v0.1.6`. `.github/workflows/release.yml` does the rest.

## License

[MIT](LICENSE). Copyright (c) 2026 LongToKit.
