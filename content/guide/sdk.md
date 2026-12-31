# TypeScript SDK

`@longtokit/stellar` has no dependencies and needs Node 20 or newer.

```bash
npm install @longtokit/stellar
```

To get an API key from the terminal, or to let an AI agent do it, use [`@longtokit/stellar-cli`](agents.md).

## Read prices

```ts
import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar";

const guard = new StellarPriceGuard({ apiKey: process.env.LPG_STELLAR_KEY! });

try {
  const p = await guard.getPrice("EURUSD_LIVE");
  const price = BigInt(p.price); // 14 decimals
} catch (e) {
  if (e instanceof UnsafePriceError) pauseTrading(e.code);
  else throw e;
}
```

| Method | Returns |
|---|---|
| `getPrice(feed)` | The safe price. Throws `UnsafePriceError` on a refusal |
| `check(feed)` | The report for each oracle. Does not throw on a refusal |
| `incidents()` | Past status changes |
| `quota` | `{ limit, remaining, resetAt }` from the last answer. Reading it costs no call |

[Code templates](examples.md) has complete programs built on these methods.

## Manage an account

`StellarPriceGuardAccount.login({ account, signMessage })` returns an object with `info`, `keys`, `createKey`, `revokeKey`, `webhooks`, `createWebhook` and `deleteWebhook`. `signMessage` receives a text and returns the SEP-53 signature as base64.

## Subscribe

`new StellarPriceGuardBilling().checkout({ payer, account, plan })` returns an unsigned transaction. The same class has `plans()` and `feeds()`. See [Plans](plans.md).

## Options

| Option | Default |
|---|---|
| `baseUrl` | `https://stellar.longtokit.xyz` |
| `timeoutMs` | 10,000 for each attempt |
| `retries` | 2, for reads after a network error or status 502, 503 or 504 |

All errors are `StellarPriceGuardError` with `status`, `code` and `details`. Keep API keys on your server, not in browser code.
