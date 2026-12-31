"use client";

import { useState } from "react";
import s from "../_site/site.module.css";

const samples = (feed: string): [string, string][] => [
  ["TypeScript SDK", `import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar";

const guard = new StellarPriceGuard({ apiKey: process.env.LPG_STELLAR_KEY! });

try {
  const p = await guard.getPrice("${feed}");
  trade(BigInt(p.price)); // 14 decimals
} catch (e) {
  if (e instanceof UnsafePriceError) pauseTrading(e.code);
  else throw e;
}`],
  ["HTTP", `curl https://stellar.longtokit.xyz/api/v1/stellar/price/${feed} \\
  -H "Authorization: Bearer $LPG_STELLAR_KEY"

# 200: { "feed": "${feed}", "price": "106765456516932", "decimals": 14, ... }
# 409: { "error": { "code": "DIVERGENCE", ... } }`],
  ["Soroban contract", `// PriceGuardClient: see "Use the contract" in the docs
let p = PriceGuardClient::new(&env, &guard_id)
    .get_price(&Symbol::new(&env, "${feed}"));

// An unsafe price fails the call and rolls back your transaction.
// To handle the refusal yourself, use try_get_price.`],
  ["Webhook", `import { verifyWebhook } from "@longtokit/stellar";

// Throws if the signature is wrong or older than five minutes
const event = await verifyWebhook(rawBody, headers["x-price-guard-signature"], secret);

if (event.data.status !== "OK") pauseTrading(event.data.status);`],
];

export function CodeSamples({ feed }: { feed: string }) {
  const [active, setActive] = useState(0);
  const all = samples(feed);
  return (
    <div className={s.code}>
      <div className={s.codeNav} role="group" aria-label="Choose an example">
        {all.map(([name], i) => (
          <button key={name} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>{name}</button>
        ))}
      </div>
      <pre tabIndex={0} aria-label={`${all[active][0]} example`}><code>{all[active][1]}</code></pre>
    </div>
  );
}
