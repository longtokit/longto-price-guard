<img src="https://stellar.longtokit.xyz/brand/logo.png" alt="Stellar Price Guard" height="44">

# @longtokit/stellar

TypeScript SDK for the Stellar Price Guard API. No dependencies.

```bash
npm install @longtokit/stellar
```

Building with an AI agent, or want a key from the terminal? See [`@longtokit/stellar-cli`](https://www.npmjs.com/package/@longtokit/stellar-cli).

```ts
import { StellarPriceGuard, StellarPriceGuardAccount, StellarPriceGuardBilling, UnsafePriceError, verifyWebhook } from "@longtokit/stellar";

const baseUrl = "https://stellar.longtokit.xyz"; // the default; use http://localhost:3000 for a local server

// 1. Subscribe (optional). The treasury pays for the organisation's account.
const { xdr } = await new StellarPriceGuardBilling({ baseUrl }).checkout({ payer: "G...", account: "G...", plan: "team" });
// sign `xdr` with the payer's wallet and submit it to Stellar

// 2. Log in with the account's Stellar key and create an API key.
const account = await StellarPriceGuardAccount.login({ baseUrl, account: "G...", signMessage: walletSignMessage }); // base64, SEP-53
const { key } = await account.createKey("risk-engine");

// 3. Read prices.
const guard = new StellarPriceGuard({ baseUrl, apiKey: key });
try {
  const p = await guard.getPrice("EURUSD_LIVE");
  const price = BigInt(p.price); // 14 decimals
} catch (e) {
  if (e instanceof UnsafePriceError) {
    // oracles are stale or disagree: stop, do not fall back to another price
  }
}

// 4. Alerts: verify the raw body before parsing it.
const event = await verifyWebhook(rawBody, headers["x-price-guard-signature"], secret);
```

Errors are `StellarPriceGuardError` with `status`, `code` and `details`. Reads retry twice after network errors and 502/503/504.
