# Limits and security

## What is real today

| Part | State |
|---|---|
| Guard, vault and Chainlink adapter | Deployed on Stellar testnet |
| Chainlink EURC/USD | Real testnet feed |
| Reflector FX, EUR | Real testnet feed |
| Mock A and mock B | Mocks, used only in the `EURUSD` sandbox feed |
| Security audit | None |

The feeds are named after EUR/USD, but the Chainlink source is EURC/USD. EURC follows the euro closely; it is not the same thing.

## What the guard cannot do

- **It cannot fix one bad source.** An asset needs at least two independent oracles. Two oracles that read the same market can both be wrong.
- **It cannot see an attack on most sources at once.** If they move together, the median moves too.
- **It cannot promise availability.** Refusing is its job. Decide in advance what your protocol does without a price; for example, block new borrowing but still allow repayment.
- **An admin key controls the feeds** on the shared testnet guard.

## How the service protects accounts

- API keys are stored as SHA-256 hashes and shown once.
- Login messages work once and expire after five minutes.
- Access comes from the subscription contract, not from a flag in our database.
- If Stellar cannot be read, the API answers 503 rather than an old price.

## Shared demo

The dashboard's buttons move the mock oracles for everyone, so another visitor can change what the `EURUSD` sandbox returns while you test. `EURUSD_LIVE` is not affected.

Report a security issue to use@longtokit.xyz. Please do not open a public issue first.
