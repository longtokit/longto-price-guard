# Code templates

Copy a template, add your API key and run it. Each one stops safely when the price is refused.

## Before you start

You need Node 22.13 or newer and an API key from the [API keys page](/account). The Free plan is enough to try every template except the alert receiver.

```bash
npm init -y
npm install @longtokit/stellar
```

Save this as `.env` and put your key in it:

```bash
LPG_STELLAR_KEY=paste-your-api-key-here
PRICE_GUARD_URL=https://stellar.longtokit.xyz
```

Add `.env` to `.gitignore`. The key belongs on a server or on your own computer, never in browser code.

## Choose a template

| You want to | Template | Plan to start with |
|---|---|---|
| Check once from a shell or CI | [Shell script](#shell-script) | Free |
| Stop a payment or trade when the price is unsafe | [Guard one action](#guard-one-action) | Free |
| Run a bot all day | [Bot that runs all day](#bot-that-runs-all-day) | Free to test, Developer for a check every 15 seconds |
| Show the rate on a website | [Rate for a website](#rate-for-a-website) | Free to test, Developer for a fresher rate |
| Give the price to an AI model as a tool | [Tool for an AI model](#tool-for-an-ai-model) | Free |
| Work in Python | [Python](#python) | Free |
| Hear about a problem without asking | [Alert receiver](#alert-receiver) | Developer |

The JavaScript templates share one file, `guard.mjs`. Create it first.

## The shared file

It turns every outcome into one object, so your code cannot use a price by accident. It also keeps an answer for a few seconds, so ten parts of your program that ask together use one call. When 80% of the month's calls are used, it warns you once.

Save this as `guard.mjs`:

```js
import { StellarPriceGuard, StellarPriceGuardError, UnsafePriceError } from "@longtokit/stellar";

const guard = new StellarPriceGuard({
  apiKey: process.env.LPG_STELLAR_KEY,
  baseUrl: process.env.PRICE_GUARD_URL,
});
const answers = new Map();
let warned = false;

/**
 * Asks for a price. The result is one of:
 *   { ok: true, price, decimals, priceFloat, sourcesUsed, checkedAt, ... }
 *   { ok: false, refused, needsHuman, code, message, retryInSecs }
 * `maxAgeSecs`: how old an answer may be. Keep it at 5 or less before an action.
 */
export function readPrice({ feed = "EURUSD_LIVE", maxAgeSecs = 5 } = {}) {
  const kept = answers.get(feed);
  if (kept && Date.now() - kept.at < maxAgeSecs * 1000) return kept.answer;
  const answer = ask(feed);
  answers.set(feed, { at: Date.now(), answer });
  return answer;
}

/** Says so once, while there is still time to act, when 80% of the month's calls are used. */
function watchQuota() {
  const q = guard.quota;
  if (!q || warned || q.remaining > q.limit * 0.2) return;
  warned = true;
  console.error(`Price Guard: ${q.remaining} of ${q.limit} calls left until ${new Date(q.resetAt * 1000).toISOString()}`);
}

async function ask(feed) {
  try {
    return { ok: true, ...(await guard.getPrice(feed)) };
  } catch (e) {
    if (!(e instanceof StellarPriceGuardError)) throw e;
    return {
      ok: false,
      refused: e instanceof UnsafePriceError, // the oracles are stale or disagree
      needsHuman: [401, 402, 404].includes(e.status) || e.code === "QUOTA_EXCEEDED", // waiting does not help
      code: e.code,
      message: e.message,
      retryInSecs: e.details.retryAfter ?? 30,
    };
  } finally {
    watchQuota();
  }
}
```

## Guard one action

Use this before a conversion, a payout, a rebalance or a liquidation. It calculates in whole cents, because `priceFloat` can lose digits.

Save this as `convert.mjs`:

```js
import { readPrice } from "./guard.mjs";

const eurCents = BigInt(process.argv[2] ?? "10000"); // 10000 = 100.00 EUR

const p = await readPrice();
if (!p.ok) {
  console.error(`Not converted: ${p.code}. ${p.message}`);
  process.exit(p.refused ? 3 : 1);
}

// USD for one EUR, as an integer with p.decimals decimals. The result is rounded down.
const usdCents = (eurCents * BigInt(p.price)) / 10n ** BigInt(p.decimals);
console.log(`${eurCents} EUR cents = ${usdCents} USD cents, agreed by ${p.sourcesUsed} oracles`);

// Your action goes here, right after the check.
```

```bash
node --env-file=.env convert.mjs 10000
```

The exit code is 0 for a price, 3 for a refusal and 1 for any other problem, so a script or an agent can tell them apart.

## Bot that runs all day

It pauses while the price is refused, waits when it is asked to, and stops when only a person can help.

Save this as `bot.mjs`:

```js
import { setTimeout as sleep } from "node:timers/promises";
import { readPrice } from "./guard.mjs";

// 600 seconds fits the Free plan. See "How often can I call?" before you lower it.
const everySecs = Number(process.env.CHECK_EVERY_SECS ?? 600);
let paused = false;

async function act(p) {
  // Your strategy goes here. It runs only with a safe price.
  console.log(new Date().toISOString(), "price", p.priceFloat);
}

while (true) {
  const p = await readPrice();
  let waitSecs = everySecs;
  if (p.ok) {
    if (paused) console.log("The price is safe again");
    paused = false;
    await act(p);
  } else if (p.needsHuman) {
    console.error(`Stopped: ${p.code}. ${p.message}`);
    process.exit(1);
  } else {
    if (!paused) console.error(`Paused: ${p.code}`);
    paused = true;
    waitSecs = Math.max(everySecs, p.retryInSecs);
  }
  await sleep(waitSecs * 1000);
}
```

```bash
CHECK_EVERY_SECS=600 node --env-file=.env bot.mjs
```

## Rate for a website

Visitors ask your server and your server asks Price Guard. The key stays private, and a thousand visitors cost the same as one.

Save this as `server.mjs`:

```js
import { createServer } from "node:http";
import { readPrice } from "./guard.mjs";

// How old the displayed rate may be. 600 fits the Free plan, 15 fits Developer.
const maxAgeSecs = Number(process.env.RATE_MAX_AGE_SECS ?? 600);

createServer(async (req, res) => {
  const send = (status, body) =>
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(body));
  if (req.url !== "/rate") return send(404, { error: "NOT_FOUND" });
  try {
    const p = await readPrice({ maxAgeSecs });
    if (p.ok) return send(200, { rate: p.priceFloat, checkedAt: p.checkedAt });
    console.error(p.code, p.message); // for you; visitors only need to know there is no rate
    send(503, { error: "RATE_NOT_AVAILABLE" });
  } catch (e) {
    console.error(e);
    send(500, { error: "INTERNAL" });
  }
}).listen(Number(process.env.PORT ?? 8080));
```

```bash
node --env-file=.env server.mjs
curl http://localhost:8080/rate
```

Show `checkedAt` next to the rate. This answer is for display: before a payment, read again with `readPrice()`.

## Tool for an AI model

Use this when you call a model from your own code. A coding agent with a terminal does not need it: see [Use with AI agents](agents.md).

Save this as `tool.mjs`:

```js
import { readPrice } from "./guard.mjs";

export const tool = {
  name: "get_safe_eurusd_price",
  description:
    "Returns the EUR/USD price that several oracles on Stellar testnet agree on, or a refusal. " +
    "Call it right before any step that depends on this price. After a refusal, stop that step: " +
    "do not estimate, reuse an earlier price or take one from another source.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

/** Run this when the model calls the tool, and send the text back as the tool's result. */
export async function runTool() {
  const p = await readPrice();
  if (p.ok) {
    return JSON.stringify({ status: "SAFE", usdPerEur: p.priceFloat, sourcesUsed: p.sourcesUsed, checkedAt: p.checkedAt });
  }
  return JSON.stringify({
    status: p.refused ? "REFUSED" : "UNAVAILABLE",
    code: p.code,
    instruction: "There is no price. Stop the step that needed it and tell the user why.",
  });
}

// Try it without a model: node --env-file=.env tool.mjs
if (import.meta.main ?? process.argv[1]?.endsWith("tool.mjs")) console.log(await runTool());
```

`parameters` is a JSON Schema. Some model APIs use another name for this field, such as `input_schema`. Check yours.

The text asks the model to stop, but it cannot force it. Put the same check in the code that moves money, as in [Guard one action](#guard-one-action).

## Rules for a coding agent

Paste this into the `AGENTS.md`, `CLAUDE.md` or `GEMINI.md` of your project:

```text
## Prices
- Read EUR/USD only through readPrice() in guard.mjs. Read it right before the
  step that uses it.
- When ok is false, stop that step. Do not use an older price, another API or
  an estimate.
- Calculate with BigInt(price) and decimals. priceFloat is for display.
- The key is in .env as LPG_STELLAR_KEY. Do not print or commit it.
- On QUOTA_EXCEEDED or KEY_LIMIT, tell me the plan and the calls used. Do not
  buy a plan without my yes.
```

## Shell script

It needs only `curl`. Save this as `check.sh`:

```bash
#!/usr/bin/env bash
# Exit code: 0 safe, 3 refused, 1 no answer
set -u
set -a; . ./.env; set +a

answer=$(curl -s --max-time 10 -w '\n%{http_code}' \
  "$PRICE_GUARD_URL/api/v1/stellar/price/EURUSD_LIVE" \
  -H "Authorization: Bearer $LPG_STELLAR_KEY")
newline=$'\n'
status=${answer##*"$newline"}
body=${answer%"$newline"*}
echo "$body"

case "$status" in
  200) exit 0 ;;
  409) echo "Refused: do not continue" >&2; exit 3 ;;
  *)   echo "No price (HTTP $status)" >&2; exit 1 ;;
esac
```

```bash
bash check.sh && ./deploy-or-pay.sh
```

The second command runs only when the price is safe.

## Python

It uses only the standard library. Save this as `price_guard.py`:

```python
import json
import os
import sys
import time
import urllib.error
import urllib.request
from decimal import Decimal

URL = os.environ.get("PRICE_GUARD_URL", "https://stellar.longtokit.xyz")


class Refused(Exception):
    """The oracles are stale or disagree. Stop: do not use another price."""


def read_price(feed="EURUSD_LIVE"):
    """Returns the safe price as a Decimal. Raises Refused, or RuntimeError when there is no answer."""
    request = urllib.request.Request(
        f"{URL}/api/v1/stellar/price/{feed}",
        headers={"Authorization": f"Bearer {os.environ['LPG_STELLAR_KEY']}", "User-Agent": "my-bot"},
    )
    reason = ""
    for attempt in range(3):
        if attempt:
            time.sleep(attempt)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                p = json.load(response)
                return Decimal(p["price"]).scaleb(-p["decimals"])
        except urllib.error.HTTPError as e:
            try:
                error = json.load(e)["error"]
            except (ValueError, KeyError):
                error = {"code": "HTTP_ERROR", "message": str(e)}
            reason = f"{error['code']}: {error['message']}"
            if e.code == 409:
                raise Refused(error["code"]) from None
            if e.code < 500:  # a key, plan or limit problem: asking again at once does not help
                raise RuntimeError(reason) from None
        except OSError as e:  # network problem or timeout
            reason = str(e)
    raise RuntimeError(reason)


if __name__ == "__main__":
    try:
        print("USD for one EUR:", read_price())
    except Refused as e:
        print("Refused:", e, file=sys.stderr)
        sys.exit(3)
```

```bash
set -a; . ./.env; set +a
python3 price_guard.py
```

## Alert receiver

Price Guard calls your server when the guard starts or stops refusing. Your bot can pause without spending calls to find out. This needs the Developer plan or higher.

Save this as `alerts.mjs`:

```js
import { createServer } from "node:http";
import { verifyWebhook } from "@longtokit/stellar";

const secret = process.env.PRICE_GUARD_WEBHOOK_SECRET;
const seen = new Set();

function onChange({ status, previous }) {
  // Tell your bot or your team here.
  console.log(status === "OK" ? "Safe again" : `Pause: ${status}`, `(before: ${previous ?? "unknown"})`);
}

createServer(async (req, res) => {
  if (req.method !== "POST") return res.writeHead(405).end();
  let body = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    body += part;
    if (body.length > 10_000) return res.writeHead(413).end();
  }
  let event;
  try {
    event = await verifyWebhook(body, String(req.headers["x-price-guard-signature"]), secret);
  } catch {
    return res.writeHead(401).end(); // not from Price Guard
  }
  res.writeHead(204).end(); // answer first: there are 5 seconds
  const { id, feed } = event.data;
  if (feed !== "EURUSD_LIVE" || seen.has(id)) return; // another feed, or a repeated delivery
  seen.add(id);
  onChange(event.data);
}).listen(Number(process.env.PORT ?? 8081));
```

Then register its public https address once. Log in with the testnet account that owns the plan, as in the [Quickstart](quickstart.md):

```js
const hook = await account.createWebhook("https://example.com/price-guard");
console.log(hook.secret); // shown once: store it as PRICE_GUARD_WEBHOOK_SECRET
```

An alert adds to `readPrice()`. It does not replace it: a short problem between two checks can be missed. See [Webhooks](webhooks.md).

## How often can I call?

All keys of an account share one monthly limit. Refused calls and failed calls count too. These intervals leave room for a 31-day month:

| Plan | One program, all day | Calls in 31 days | Monthly limit |
|---|---|---:|---:|
| Free | Every 10 minutes | 4,464 | 5,000 |
| Developer | Every 15 seconds | 178,560 | 200,000 |
| Team | Every 2 seconds | 1,339,200 | 2,000,000 |
| Enterprise | 5 programs, every second each | 13,392,000 | 20,000,000 |

For your own number: `2,678,400 ÷ seconds between calls × number of programs`.

Every answer tells you what is left: `guard.quota` in the SDK, or the `X-Quota-Remaining` header.

Spend fewer calls before you pay for more:

- Read when you are about to act, not on a timer, if your program acts rarely.
- Share answers with `guard.mjs`. Asking more than once every 2 seconds returns the same report.
- Use one alert instead of many checks that only wait for a problem to end.

## When a bigger plan is worth it

| What you see | What it means | Plan |
|---|---|---|
| `QUOTA_EXCEEDED`, or the [API keys page](/account) shows most of the limit used before the month ends | Your program needs more calls than the plan has | The one whose limit fits the formula above |
| `RATE_LIMITED` again and again | Too many calls in one minute. Try `guard.mjs` first | Developer: 120 a minute. Team: 600 |
| `KEY_LIMIT` when you add a service | Each service should have its own key, so that you can revoke one alone | Developer: 2 keys. Team: 10 |
| You learn about a refusal too late | You need alerts | Developer: 1 webhook. Team: 10 |
| You must explain what happened last month | You need a longer incident history | Developer: 30 days. Team: 90 |

A bigger plan does **not** give a better price or fewer refusals. Every plan reads the same contract.

[Compare the plans](/pricing), or choose one on the [API keys page](/account). Your keys keep working and get the new limits within about 30 seconds, with no change in your code.

## Before you leave it running

1. Test a refusal. Pass `{ feed: "EURUSD" }` to `readPrice`, choose **Manipulate +25%** on the [dashboard](/dashboard) and check that your program stops.
2. Test a wrong key. The program must stop with `INVALID_API_KEY`, not continue without a price.
3. Decide what happens without a price. For example, block new positions but still allow repayments.
4. Give each service its own key and name, so that you can revoke one without stopping the others.
5. Look at **Successful calls** on the [API keys page](/account) after a day and compare it with the table above.

Price Guard runs on testnet and has not been audited. Do not use it with real value.
