# Quickstart

Get an API key and read a guarded price. You need Node 22.13 or newer. The Free plan needs no payment and no XLM.

## 1. Install the SDK

```bash
mkdir my-bot && cd my-bot && npm init -y
npm install @longtokit/stellar @stellar/stellar-sdk
```

`@stellar/stellar-sdk` is only needed to create a key from code in step 2.

## 2. Create an API key

The quickest way is the [API keys page](/account): sign in with a browser wallet, create a key and copy it. Then go to step 3.

An AI agent or a terminal can do it too: see [Use with AI agents](agents.md).

To do it from code instead:

You log in by signing a message with a Stellar key. There is no email and no password. Save this as `key.mjs`:

```js
import { Keypair } from "@stellar/stellar-sdk";
import { StellarPriceGuardAccount } from "@longtokit/stellar";

const me = process.env.STELLAR_SECRET ? Keypair.fromSecret(process.env.STELLAR_SECRET) : Keypair.random();
const account = await StellarPriceGuardAccount.login({
  account: me.publicKey(),
  signMessage: (text) => Buffer.from(me.signMessage(text)).toString("base64"),
});
const { key } = await account.createKey("my-bot");
console.log("API key:", key);
```

Run `node key.mjs`. The key is shown once, so store it. Without `STELLAR_SECRET` the script uses a throwaway account that you cannot log in to again. Set it to a testnet key you keep if you want to manage or revoke the key later.

## 3. Read a price

Save this as `price.mjs`:

```js
import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar";

const guard = new StellarPriceGuard({ apiKey: process.env.LPG_STELLAR_KEY });
try {
  const p = await guard.getPrice("EURUSD_LIVE");
  console.log(p.priceFloat, `from ${p.sourcesUsed} oracles`);
} catch (e) {
  if (!(e instanceof UnsafePriceError)) throw e;
  console.log("Refused:", e.code);
}
```

```bash
LPG_STELLAR_KEY=lpg_stellar_test_... node price.mjs
```

For a complete bot, a payment check, a website rate or Python, copy one of the [code templates](examples.md).

## If the price is refused

A refusal means that Chainlink and Reflector disagree by too much, or that one of them is out of date. `check("EURUSD_LIVE")` shows which.

To see a refusal on purpose, use the sandbox feed `EURUSD`. Open the [dashboard](/dashboard), choose **Manipulate +25%**, and call `getPrice("EURUSD")`. The sandbox also refuses about 15 minutes after its mock oracles were last updated. Choose **Healthy** to refresh them.

## Use a local server

Pass `baseUrl: "http://localhost:3000"` to `login` and to `StellarPriceGuard`.
