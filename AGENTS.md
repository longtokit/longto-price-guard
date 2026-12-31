# AGENTS.md

Instructions for AI agents (and humans) working on or judging this repo.

## Run
```bash
npm install
npm run test:contracts   # Rust unit tests, offline
npm test                 # service + SDK tests, offline
npm run deploy           # needs Stellar CLI 30.x + Rust wasm32v1-none; deploys to testnet
npm run finish:testnet   # feeds, demos, subscription contract, evidence in the docs
npm run demo             # end-to-end testnet run, prints explorer links
npm run dev              # http://localhost:3000
```
`npm run typecheck` and `npm run build` must pass before committing.

## Layout
- `contracts/price-guard` – the product. Logic in `evaluate()`, helpers `median`, `deviation_bps`, `normalise` are pure and unit-tested.
- `contracts/guarded-vault` – example consumer; maps guard errors 2/3 to its own 12/13.
- `contracts/mock-oracle` – SEP-40 mock for demos/tests only.
- `contracts/subscription` – prepaid plans for the hosted API.
- `lib/service` – hosted API. `http.ts` routes, `service.ts` rules, `store.ts` SQLite, `redis-store.ts` Redis (both must pass `tests/store.test.ts`), `chain.ts` the only file that talks to Stellar.
- `lib/service/plans.ts` – the single place for plans; re-run `npm run deploy:subscription` after changing a price.
- `packages/sdk` – TypeScript SDK. Keep it dependency-free.
- `packages/cli` – `price-guard` for AI agents. `skill/SKILL.md` is also served at `/skill.md`; keep it in step with `guide/agents.md`. Never print a secret, never sign a payment that `verifyPayment` did not check.
- `lib/` – shared by the Next.js API routes and the `scripts/` (no Next-only imports here).
- `app/page.tsx` + `app/_landing` – landing page. The dashboard is `app/dashboard`; wallet login, keys and payment are in `app/account`. Every page uses the navbar, footer and styles in `app/_site`.
- Logo and icons: `app/favicon.ico`, `app/icon.svg`, `app/apple-icon.png`, `public/brand`.
- `lib/feeds.ts` – the live and sandbox feeds.
- `deployments/testnet.json` – public contract IDs written by `scripts/setup.ts`.
- `content/guide` – source of `/document`; register new pages in `lib/guide.ts`. Update it when the API, SDK or plans change. The programs in `examples.md` run in `tests/examples.test.ts`.

## Release
Both packages share one version. Raise both, add a `CHANGELOG.md` section, publish to npm (SDK first), then push the tag `v<version>`: `.github/workflows/release.yml` publishes to GitHub Packages and creates the release.

## Reading the guard as an agent
`GET /api/stellar/check` returns `{ report: { status, median, readings[] } }`. Only act on a price when `status === "OK"`.
With an API key: `GET /api/v1/stellar/price/EURUSD_LIVE` returns a price, or 409 when it is unsafe. Spec: `/openapi.stellar.json`.

## Rules
- Testnet only. Never commit `.env.local` or any secret key.
- Structs passed to contracts are XDR maps with alphabetically sorted keys: use `lib/scval.ts`.
