# HTTP API

Base URL: `https://stellar.longtokit.xyz/api/v1/stellar`

The full specification is in [openapi.stellar.json](/openapi.stellar.json).

## Read a price

```bash
curl https://stellar.longtokit.xyz/api/v1/stellar/price/EURUSD_LIVE \
  -H "Authorization: Bearer $LPG_STELLAR_KEY"
```

```json
{
  "feed": "EURUSD_LIVE",
  "price": "106765456516932",
  "decimals": 14,
  "priceFloat": 1.06765456516932,
  "sourcesUsed": 2,
  "oldestReadingAt": 1798517000,
  "checkedAt": 1798518217
}
```

Use `price`, an integer in a string, for calculations. `priceFloat` is for display. The numbers above are an example.

An unsafe price returns status 409 and never contains a price:

```json
{ "error": { "code": "DIVERGENCE", "message": "The guard rejected the price: do not trade on it", "feed": "EURUSD_LIVE", "checkedAt": 1798518217 } }
```

Ready programs for the shell, JavaScript and Python are in [Code templates](examples.md).

## Endpoints

| Endpoint | Authorization | Returns |
|---|---|---|
| `GET /price/{feed}` | API key | Safe price, or 409 |
| `GET /check/{feed}` | API key | Report for each oracle, also when unsafe |
| `GET /incidents` | API key | Status changes, newest first |
| `GET /feeds` | None | Feeds; `live` ones use real oracles only |
| `GET /plans` | None | Plans and limits |
| `POST /checkout` | None | Unsigned payment transaction |
| `POST /auth/challenge` | None | Message to sign |
| `POST /auth/login` | Signature | Session token, valid for 1 hour |
| `GET /account` | Session | Plan, expiry and usage |
| `GET /keys`, `POST /keys`, `DELETE /keys/{id}` | Session | API keys |
| `GET /webhooks`, `POST /webhooks`, `DELETE /webhooks/{id}` | Session | Webhooks |

API keys and session tokens both go in `Authorization: Bearer ...`. They are not interchangeable.

## Errors

| Status | Code | What to do |
|---|---|---|
| 409 | `DIVERGENCE`, `NOT_ENOUGH_FRESH_SOURCES` | Stop. Do not fall back to another price |
| 401 | `INVALID_API_KEY`, `SESSION_INVALID` | Check the key, or log in again |
| 402 | `KEY_LIMIT`, `PLAN_REQUIRED`, `WEBHOOK_LIMIT` | Upgrade, or remove a key or webhook |
| 429 | `RATE_LIMITED` | Wait for the number of seconds in `Retry-After` |
| 429 | `QUOTA_EXCEEDED` | Upgrade, or wait for the next month (UTC) |
| 503 | `CHAIN_UNAVAILABLE` | Stellar could not be read. Try again; no old price is served |

Every authorised call counts toward the quota, including calls that end in 409 or 503. `GET /account` also returns `succeeded` (calls that returned data) and `refused` (409). Every answer to such a call says what is left of the month:

| Header | Meaning |
|---|---|
| `X-Quota-Limit` | Calls per month of your plan |
| `X-Quota-Remaining` | Calls left, after this one |
| `X-Quota-Reset` | Unix time when the count starts again |

Results are shared between callers for up to 2 seconds.
