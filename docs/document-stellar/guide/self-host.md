# Run your own

## Locally

```bash
npm install
npm test
npm run dev        # http://localhost:3000
npm run watch      # alerts, in a second terminal
```

The repository already contains the testnet contract IDs. To deploy your own contracts you also need Rust with the `wasm32v1-none` target and Stellar CLI 30:

```bash
npm run deploy                # guard, vault, adapter, mocks
npm run finish:testnet        # demos, paid plans and the evidence in the docs
```

## On Vercel

1. Run `npm run finish:testnet` first and keep the `deployments` folder. Without it there is no live feed, and everyone is on the Free plan.
2. `npx vercel link` creates the project. Do not let it write `.env.local`: that file holds your `DEMO_SECRET`.
3. `npx vercel integration add upstash` adds a Redis database. Local files do not last on serverless hosting.
4. Set the variables below with `npx vercel env add NAME --environment production`.
5. `npx vercel deploy --prod`. A changed variable works only after the next deployment.
6. `npx vercel domains add your.domain project-name`, then create the DNS record that Vercel shows.

`package.json` limits Node to versions 22 and 24, so Vercel uses 24.

| Variable | Needed for |
|---|---|
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | Keys, usage and incidents. The API answers 503 without them |
| `DEMO_SECRET` | The dashboard's buttons. Use a testnet account that holds nothing else |
| `CRON_SECRET` | Alerts |
| `NEXT_PUBLIC_SITE_URL` | Only if the address is not `https://stellar.longtokit.xyz` |
| `STELLAR_RPC_URL` | Optional: your own RPC provider |

## Alerts on Vercel

Let a scheduler call this every minute. Vercel's own cron does that on the Pro plan; on Hobby it runs once a day, so use an outside scheduler. Without it, everything works except webhooks and incident history.

```bash
curl https://stellar.longtokit.xyz/api/stellar/cron/watch -H "Authorization: Bearer $CRON_SECRET"
```

## Check a deployment

```bash
curl https://stellar.longtokit.xyz/api/v1/stellar/plans    # 200: the API runs
curl https://stellar.longtokit.xyz/api/stellar/check       # 200: Stellar is reachable
curl -X POST https://stellar.longtokit.xyz/api/v1/stellar/auth/challenge \
  -H "content-type: application/json" \
  -d '{"account":"GBU7S7SMPMLWQTZHBALPWFIQLOSBLQ3AAYAH3BRLDRPD3D5TTLPX73QO"}'   # 200: storage works
```
