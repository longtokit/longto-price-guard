# Changelog

`@longtokit/stellar` (SDK) and `@longtokit/stellar-cli` share one version number.

## 0.1.6 (2026-12-31)

**CLI**
- `price-guard example` creates `bot.mjs`, a first program, and shows the commands that start it. It never replaces an existing file.

**SDK**
- No change in the code.

## 0.1.5 (2026-12-31)

**CLI**
- `price` and `check` say which key they use and where it comes from: `key.prefix` and `key.from`.
- `status` says when `price` uses a key of another account.

**Website**
- The API keys page explains which calls its numbers count.

**SDK**
- No change in the code.

## 0.1.4 (2026-12-31)

**API**
- Every call with an API key returns `X-Quota-Limit`, `X-Quota-Remaining` and `X-Quota-Reset`, also when the price is refused.

**SDK**
- `guard.quota` holds the calls left this month, from the last answer.
- `usage.resetAt` in the account information.

**CLI**
- `price` and `check` report the calls left, and add a `notice` once 80% are used.
- The skill points agents to the tested [code templates](https://stellar.longtokit.xyz/document/examples).

**Website**
- Code templates for the shell, JavaScript, Python, AI tools and alerts, with a copy button on every code block.
- A notice on the API keys page once 80% of the monthly calls are used.

**Licence**
- MIT, copyright LongToKit.

## 0.1.3 (2026-12-31)

- The account information tells successful and refused calls apart: `usage.succeeded` and `usage.refused`.
- The CLI reads `LPG_STELLAR_KEY` and `PRICE_GUARD_URL` from a project's `.env` file.
- The API keys page has templates to connect an agent. The site has a menu for small screens and a button back to the top.

## 0.1.2 (2026-12-31)

- New logo and icons. No change in the code of the packages.

## 0.1.1 and 0.1.0 (2026-12-31)

- First versions: guarded prices, typed refusals, API keys, webhooks, on-chain plans, and the `price-guard` command for AI agents.
