# Judges' brief: Stellar Price Guard

**Price checks for everything outside the contract.**

Site: https://stellar.longtokit.xyz · Docs: https://stellar.longtokit.xyz/document

## The problem

In February 2026 a lending pool on Stellar lost more than $10 million. An attacker moved the price of a thinly traded asset, the oracle reported it, and the pool lent against it. [BlockSec's analysis](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain) puts the cause in the pool's oracle setup, not in the lending contract.

Several teams now build guards for the contract side, and that is good news. The software around the contracts is still exposed: liquidation bots, market makers, treasuries and AI agents often read one price from one API and act on it. They cannot see that it is stale or manipulated.

## What we built

A service that gives off-chain teams the decision of an on-chain guard. A Soroban contract compares the oracles. Our API and SDK return its answer: a price, or a typed error with no price in it. Around that, teams get their own keys, signed alerts, an incident history, and a subscription that a treasury pays on Stellar.

## Check it yourself

<!-- evidence:start -->
| Claim | Evidence |
|---|---|
| Two real oracles agree on a live price | Feed `EURUSD_LIVE`, set in [`e0e1ce1b…`](https://stellar.expert/explorer/testnet/tx/e0e1ce1bca2d32092eab46781f84eab93b4dc1801a9247ec3fa5bce7b8a5a587) |
| It accepts a healthy price | Vault opens a position [`62f88c3e…`](https://stellar.expert/explorer/testnet/tx/62f88c3eb93c022f88acd629d118625d8a3cd52284764ee05ed71f149e6e00ac) |
| It refuses a source moved by 25% | `DIVERGENCE` after [`3abb8e63…`](https://stellar.expert/explorer/testnet/tx/3abb8e63151c61173efe67956c73334f74141cbad9b1d07260c75fe468273b18). The refusal is in simulation, so it has no transaction: repeat it with `npm run demo` |
| It refuses when too few sources are fresh | `NOT_ENOUGH_FRESH_SOURCES` after [`a3d9d706…`](https://stellar.expert/explorer/testnet/tx/a3d9d70626836114b282fcbeeae92bc627e830a6df491c2abdd3ad938a9424cb) |
| A treasury can pay for a team | Payment [`9f8bae0f…`](https://stellar.expert/explorer/testnet/tx/9f8bae0f502f8541495c878f178181109cd3298bf0a3b23b7d4bff3ca903b919) on contract [`CB4TWOU7EKTDXVR33VZKJWUHBHF4XI3H4OZD2RV3JE2TDS5GJVTW47F5`](https://stellar.expert/explorer/testnet/contract/CB4TWOU7EKTDXVR33VZKJWUHBHF4XI3H4OZD2RV3JE2TDS5GJVTW47F5) |
| One broken oracle cannot stop it | Test `broken_oracle_does_not_break_guard` |
| The code is tested | `npm run test:contracts` and `npm test`, both offline |
<!-- evidence:end -->

## Against the scoring criteria

- **Working product:** contracts on testnet, a dashboard where you break an oracle yourself, and tests that run without a network.
- **Innovation:** an on-chain guard delivered to off-chain teams, with keys, alerts and on-chain team billing in one product. Oracle medians and on-chain subscriptions each exist elsewhere, and we do not claim otherwise.
- **Market fit:** a bot or agent that acts on a wrong price loses its own money. We have not tested willingness to pay yet; interviews are the next step.
- **Code quality:** pure, tested price logic; one file talks to Stellar; the SDK has no dependencies.

## What is not finished

Testnet only. No audit. One currency pair with two real sources. The sandbox feed adds two mocks so that you can cause a failure. We have no paying customers.
