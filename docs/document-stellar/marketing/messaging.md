# Messaging guide

## Core lines

| Use | Text |
|---|---|
| Tagline | Check the price before you use it. |
| Position | Price checks for everything outside the contract. |
| One sentence | Stellar Price Guard gives bots, risk teams and agents one price that several oracles agree on, or a clear refusal. |
| With LongToKit | LongToKit checks the token. Stellar Price Guard checks the price. |
| 50 words | On-chain guards protect contracts. Stellar Price Guard protects the bots, risk desks and agents around them. A contract compares the oracles; our API returns one agreed price or a refusal. Teams get their own keys, signed alerts and a subscription their treasury pays on Stellar. |

## By audience

| Audience | They worry about | Say | Send them to |
|---|---|---|---|
| Bot and agent builders | Acting on a wrong number at 3 a.m. | A price or a typed error, never a guess | `/document/quickstart` |
| Risk teams | Finding out too late | Signed alerts and a history of every status change | `/document/webhooks` |
| Organisations | Shared accounts and card payments | Your treasury pays on-chain; each service gets its own key | `/document/plans` |
| Lending pool operators | One bad price drains the pool | One call compares your oracles and stops when they disagree | `/document/contract` |
| Judges | Claims they cannot check | Break an oracle on the dashboard and watch the vault refuse | `judges-brief.md` |

## Safe to say, and not

| Say | Do not say | Why |
|---|---|---|
| Built to stop this type of failure | We would have prevented the YieldBlox loss | The guard needs a second independent source for that asset |
| Runs on Stellar testnet | Live, or production ready | Not on mainnet, not audited |
| Works with any SEP-40 oracle, and with Chainlink through our adapter | Integrated with RedStone or Pyth | RedStone is not configured, and Pyth has no adapter |
| Free for on-chain callers | The first price guard on Stellar | Many exist, several from this hackathon |
| We bring an on-chain guard to off-chain teams | Other guards are worse | Some do more on-chain than ours does |
| Part of the LongToKit family | Used by LongToKit's users | They are separate products today |
| `npm install @longtokit/stellar` | Production-ready SDK | It is published, but the service is testnet only |

## Voice

Short, plain and specific. Lead with what happens: "Oracle C is 25% off, so the vault refuses." Avoid "revolutionary", "trustless future" and "100% secure".
