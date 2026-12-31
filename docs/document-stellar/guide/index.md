# Stellar Price Guard

Price checks for everything outside the contract.

Bots, risk teams and AI agents often read one price from one API and act on it. Price Guard gives them one price that several Stellar oracles agree on, or a clear refusal. The decision is made by a contract on Stellar, so anyone can verify it.

Around that check you get API keys for your team, signed alerts, a history of every problem, and billing that a treasury can pay on-chain.

It is part of the [LongToKit](https://longtokit.xyz) family. LongToKit asks whether a **token** is safe to buy on Solana and Base. Stellar Price Guard asks whether a **price** is safe to use on Stellar.

## Two ways to use it

| You are building | Use | Cost |
|---|---|---|
| A bot, risk engine, dashboard or agent | [The API](api.md) and [TypeScript SDK](sdk.md) | Free plan, or a [subscription](plans.md) |
| A Soroban contract: lending, perps, vaults | [The contract](contract.md): one cross-contract call | Network fees only |

## Status

Price Guard runs on **Stellar testnet**. It covers one pair, EUR/USD, and has not been audited. Do not use it with real value. [Limits and security](limits.md) lists what is real and what is a mock.

## Start here

- [Quickstart](quickstart.md): from no account to a guarded price
- [Code templates](examples.md): a bot, a payment check, a website rate and more, ready to copy
- [Use with AI agents](agents.md): let Claude Code, Codex or Gemini CLI do it all
- [How it works](how-it-works.md): the rules behind every answer
- [Live dashboard](/dashboard): break an oracle and watch the vault refuse
