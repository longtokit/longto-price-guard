# Plans and payment

| | Free | Developer | Team | Enterprise |
|---|---:|---:|---:|---:|
| Price for 30 days | 0 | 29 | 199 | 999 |
| API keys | 1 | 2 | 10 | 50 |
| Calls per month | 5,000 | 200,000 | 2,000,000 | 20,000,000 |
| Calls per minute | 10 | 120 | 600 | 3,000 |
| Webhooks | 0 | 1 | 10 | 50 |
| Incident history | 1 day | 30 days | 90 days | 365 days |

Prices are in whole units of the payment token. On testnet that is test XLM or test USDC, which have no value. The [plans page](/pricing) shows whether paid plans are active and which token they use.

Not sure which one? See [how often you can call](examples.md#how-often-can-i-call) and [when a bigger plan is worth it](examples.md#when-a-bigger-plan-is-worth-it).

## How payment works

The [API keys page](/account) does these steps with a browser wallet. From your own code:

1. Call `checkout` with the payer, the account and the plan. You get an unsigned transaction.
2. The payer signs it with their wallet and submits it to Stellar within five minutes.
3. The account logs in and creates its API keys. A new payment can take 30 seconds to appear.

```ts
const { xdr } = await new StellarPriceGuardBilling().checkout({
  payer: "G...TREASURY",
  account: "G...OPERATIONS", // defaults to the payer
  plan: "team",
  periods: 3,                // 1 to 12, 30 days each
});
```

## For organisations

The payer and the account can be different. A treasury pays, while an operations account manages keys for the team. All keys share one quota, and each can be revoked alone.

## Good to know

- **No automatic renewal.** Every payment needs a signature. Paying early adds time to the end.
- **Changing plan** converts the unused time by value. Someone else can pay for your account, but cannot change your active plan without your signature. In that case `checkout` returns `needsAccountSignature: true`.
- **After expiry** the account returns to Free. Its oldest key keeps working and the others stop until you renew.
- **No custody.** The tokens go straight to the treasury. The contract has no refund function.
- **Public by design.** Anyone can read an account's plan and expiry from the contract.
