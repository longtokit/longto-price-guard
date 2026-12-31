# Webhooks

Get a message when the guard starts or stops refusing prices. Webhooks need the Developer plan or higher.

## Create one

```ts
const hook = await account.createWebhook("https://example.com/price-guard");
console.log(hook.secret); // shown once
```

The URL must be public and use https. You get events for every feed, including the sandbox, so check `data.feed`.

## What you receive

```json
{
  "type": "stellar.guard.status_changed",
  "data": { "id": 12, "feed": "EURUSD_LIVE", "status": "DIVERGENCE", "previous": "OK", "median": "106765456516932", "at": 1798518217 }
}
```

`previous` is `null` for the first recorded change. When `status` is not `OK`, `median` is there for diagnosis only. Do not use it as a price.

## Verify it

Check the signature on the raw body before you parse it:

```ts
import { verifyWebhook } from "@longtokit/stellar";

const event = await verifyWebhook(rawBody, headers["x-price-guard-signature"], secret);
```

A complete receiver is in [Code templates](examples.md#alert-receiver). `verifyWebhook` throws if the signature is wrong or older than five minutes.

## Delivery

Answer with a 2xx status within five seconds. A failed delivery is tried three times within a few seconds, then dropped. Use `GET /incidents` to catch up, and `id` to ignore duplicates.

The guard is checked at intervals set by the server, so a very short problem between two checks can be missed. Alerts add to `getPrice`; they do not replace it.
