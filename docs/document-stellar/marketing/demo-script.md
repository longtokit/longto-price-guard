# Demo video script, 2 minutes 30

Before recording: run `npm run finish:testnet` and `npm run dev`. Choose **Healthy** and check that the sandbox shows **Price accepted**. Record within 15 minutes, before the mocks go stale.

| Time | Screen | Voice |
|---|---|---|
| 0:00 | Share card | On-chain guards protect contracts. But what protects your bot? |
| 0:10 | Dashboard, live feed | This is Stellar Price Guard. Here, Chainlink and Reflector agree on the euro. Both are real testnet oracles. |
| 0:25 | `node price.mjs` from the quickstart | A bot asks our API and gets one agreed price. |
| 0:38 | Dashboard, click **Manipulate +25%** | This sandbox has two mock oracles, so we can break one. |
| 0:50 | Source table, `OUTLIER` | The contract sees that one source is twenty-five percent off. |
| 1:00 | Same script with the feed `EURUSD` | The bot now gets an error, and no number it could use by mistake. |
| 1:15 | Click **Open position**, refusal | Contracts can ask the same guard. This vault refuses too. |
| 1:28 | Terminal: `npm run demo:subscription` | Teams subscribe on Stellar. A treasury pays, the team's account logs in with its key, and each service gets its own API key. |
| 1:52 | Payment on Stellar Expert | Anyone can verify the subscription. No card and no password. |
| 2:05 | `/document/webhooks` | When a feed goes bad, the team gets a signed alert. |
| 2:14 | `/document/limits` | It is on testnet, not audited, and covers one currency pair. |
| 2:22 | Share card | Check the price before you use it. stellar dot longtokit dot xyz. |
