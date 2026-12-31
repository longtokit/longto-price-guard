# Stellar Price Guard and LongToKit Agent Arena

## What to know first

Agent Arena ranks agents on **paid LongToKit calls** on Solana or Base (50 points) and on a judges' review (50 points). Calls to Stellar Price Guard are not LongToKit calls, so they earn no usage points.

That leaves two honest ways to include it:

| Option | What it is | What is needed |
|---|---|---|
| **A. Partner tool** (recommended now) | A tool that teams may use, listed next to the SDK and MCP server. Not ranked | A page on the Arena site and a line in its docs |
| **B. Team entry** | An agent that calls LongToKit before a token trade, and Price Guard before it uses a EUR price | The agent itself. It is **not built yet** |

LongToKit runs the Arena. If its own team enters a ranked project, say so publicly and leave the judging of that entry, and any prize, to others.

## Text for option A

> **Stellar Price Guard: check the price**
>
> LongToKit tells your agent whether a token is safe to buy. Stellar Price Guard tells it whether a price is safe to use. It reads several oracles on Stellar and returns one price, or refuses when they disagree.
>
> Useful if your agent holds or pays in EURC and needs a EUR/USD price. Testnet, free plan available. Calls do not count toward your Arena score.
>
> Docs: https://stellar.longtokit.xyz/document

## Why the two belong together

| | LongToKit | Stellar Price Guard |
|---|---|---|
| Question | Is this token safe to buy? | Is this price safe to use? |
| Networks | Solana, Base | Stellar testnet |
| Answer | `SAFE`, `CAUTION`, `BLOCK` | A price, or `DIVERGENCE` / `NOT_ENOUGH_FRESH_SOURCES` |
| When unsure | No swap quote | No price |
| Payment | Per call, x402 | Free plan or prepaid subscription |
| Holds your keys | Never | Never |

The shared idea: **an agent should ask before it acts, and the tool should be able to say no.**

## Questions judges may ask

**Is this the same code as LongToKit?**
No. It is a separate repository written for Stellar. The products share the idea and the brand.

**Why would an agent need this?**
An agent cannot see that an oracle is stale. It receives a number and acts on it. Price Guard turns that case into an error the agent has to handle.

**Other teams built price guards too. What is different?**
Most protect contracts. Ours is for the software around them: bots, risk teams and agents. They get an API with team keys, alerts and on-chain billing.

**Why not use one good oracle?**
You can, until it is wrong. The guard does not replace oracles; it compares them.

**What stops someone from copying it?**
The median is easy to copy. Integrations, incident history and an audit take time. We have none of the three at scale yet.

**Do you have users?**
Not yet. The next step is ten interviews with teams that run lending pools.

## Draft for option B

Use this only after the agent exists and runs. It follows the Arena's team template.

> **What the agent does.** It trades new Solana tokens in small amounts and reports its result in euros. It asks LongToKit before every buy and Stellar Price Guard before every conversion.
>
> **How it decides.** Tokens come from Rug Radar. The agent requests `safe_swap_quote`; on `CAUTION` or `BLOCK` it skips the token. If Price Guard refuses EURUSD, the agent keeps trading in USD and marks the euro report as unavailable.
>
> **What is new.** Two independent safety checks, on two networks, that can both say no.
