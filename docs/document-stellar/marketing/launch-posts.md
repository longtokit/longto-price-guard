# Launch posts

Publish these after the site answers at https://stellar.longtokit.xyz. Attach `share-card.png` or a screen recording of the vault refusing a price.

## X, thread

**1**
On-chain price guards protect contracts.

What protects your bot?

Most bots and AI agents read one price from one API and act on it. If that price is stale or manipulated, they never know.

We built Stellar Price Guard for them. On testnet now 👇

**2**
Ask for a price. You get one of two answers:

✅ a number that several Stellar oracles agree on
⛔ an error that says why there is no safe number

Never a guess. The decision comes from a Soroban contract, so you can verify it.

**3**
Made for teams:

• one account, a key per service
• signed alerts when a feed goes bad
• your treasury pays on Stellar, no card

There is a free plan.

**4**
Try to break it. Move a sandbox oracle by 25% and watch the vault refuse.

https://stellar.longtokit.xyz

Docs: https://stellar.longtokit.xyz/document

**5**
Not yet: audited, on mainnet, or more than one currency pair.

Running a bot or an agent on Stellar? Tell us which price you would want checked first.

## LinkedIn

A price oracle can be correct and still be dangerous.

In February a lending pool on Stellar lost more than $10 million. The oracle reported a real trade. The trade was the attack.

Teams are now adding guards to contracts. The bots, risk desks and AI agents around those contracts are often still on a single price.

We built Stellar Price Guard for them. A contract compares several oracles. Our API returns the price they agree on, or refuses. Teams get their own keys and signed alerts, and their treasury can pay on Stellar.

It runs on Stellar testnet and is open source. It has not been audited, and it needs at least two independent sources for each asset.

If you manage oracle risk, I would like to hear how you do it today.

https://stellar.longtokit.xyz

## Stellar Discord or Telegram

Hi all. During Full Orbit we built an API and SDK that give bots and agents the answer of an on-chain price guard: one price that Chainlink and Reflector agree on, or a typed refusal. Keys for teams, signed webhooks, on-chain subscription. Testnet and open source.

Dashboard: https://stellar.longtokit.xyz/dashboard
Docs: https://stellar.longtokit.xyz/document

One question for people who run bots here: what do you do today when your price source looks wrong?

## Message to a team that runs bots

Subject: What does your bot do when a price is wrong?

Hi [name],

I saw that you run [bot or service] on Stellar. We built an API that compares several oracles and refuses to answer when they disagree, with alerts for the team. It is on testnet, and I would like to learn whether it fits how you work before we take it further.

Could I ask you three questions in 15 minutes: where your prices come from, what happens when one looks wrong, and what an alert would need to tell you?

If you would rather look first, you can break an oracle yourself at https://stellar.longtokit.xyz.

Thank you,
[your name]
