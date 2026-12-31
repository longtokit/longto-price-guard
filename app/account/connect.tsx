"use client";

import { useEffect, useState } from "react";
import s from "../_site/site.module.css";
import c from "./account.module.css";

const EMPTY = "paste-your-api-key-here";

const templates = (key: string, url: string, feed: string) => [
  {
    name: ".env",
    where: <>Save it as <code>.env</code> in the project where your agent works. Add <code>.env</code> to <code>.gitignore</code>.</>,
    text: `# Stellar Price Guard. Keep this file out of git.
LPG_STELLAR_KEY=${key}
PRICE_GUARD_URL=${url}
`,
  },
  {
    name: "Task for the agent",
    where: <>Paste it into Claude Code, Codex or Gemini CLI. It never contains your key.</>,
    text: `Use the stellar-price-guard skill in this project.
My API key is already in .env as LPG_STELLAR_KEY. Do not print it, do not
commit it, and do not run "price-guard setup".

1. Run "npx price-guard price ${feed}" and show me the result.
2. Create bot.mjs: it reads ${feed} once with @longtokit/stellar, prints the
   price, and exits with an error when the price is refused.
3. Run it with "node --env-file=.env bot.mjs" and tell me what happened.

If a price is refused, stop. Do not use another price source.
Do not buy a plan without asking me.
`,
  },
  {
    name: "bot.mjs",
    where: <>Or start from this program: save it as <code>bot.mjs</code>, or let <code>npx price-guard example</code> create one. Run it with <code>node --env-file=.env bot.mjs</code>.</>,
    text: `import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar";

const guard = new StellarPriceGuard({
  apiKey: process.env.LPG_STELLAR_KEY,
  baseUrl: process.env.PRICE_GUARD_URL,
});

try {
  const p = await guard.getPrice("${feed}");
  // p.price is an integer string with 14 decimals: use it for calculations
  console.log("Price:", p.priceFloat, "from", p.sourcesUsed, "oracles");
} catch (e) {
  if (!(e instanceof UnsafePriceError)) throw e;
  console.error("Refused, do not act:", e.code);
  process.exitCode = 1;
}
`,
  },
];

const INSTALL = `npm install @longtokit/stellar @longtokit/stellar-cli
npx price-guard skill
`;

/** Files to copy into an agent's project. A key that was just created is filled in. */
export function Connect({ fresh, feed }: { fresh: string | null; feed: string }) {
  const [active, setActive] = useState(0);
  const [url, setUrl] = useState("https://stellar.longtokit.xyz");
  useEffect(() => setUrl(window.location.origin), []);
  const all = templates(fresh ?? EMPTY, url, feed);

  return (
    <section className={c.block} aria-labelledby="connect-title">
      <h2 id="connect-title">Connect your agent</h2>
      <p className={c.note}>Two steps: install the tools once, then copy the files below.</p>

      <h3 className={c.sub}>1. Install in your project</h3>
      <Template text={INSTALL} label="install commands" />

      <h3 className={c.sub}>2. Copy the templates</h3>
      <div className={s.presets} role="group" aria-label="Choose a template">
        {all.map((t, i) => <button key={t.name} type="button" aria-pressed={i === active} onClick={() => setActive(i)}>{t.name}</button>)}
      </div>
      <p className={c.note}>{all[active].where}</p>
      <Template key={active + (fresh ?? "")} text={all[active].text} label={all[active].name} />
      {active === 0 && (
        <p className={c.note}>
          {fresh
            ? "Your new key is filled in. It disappears from this page when you reload."
            : <>Replace <code>{EMPTY}</code> with your key. A full key is shown only when you create it, so if you have lost it, revoke it and create a new one.</>}
        </p>
      )}
      <p className={c.note}>
        Need a bot that runs all day, a rate for your website, Python or alerts? See all{" "}
        <a href="/document/examples">code templates</a>.
      </p>
    </section>
  );
}

function Template({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied("Copied");
    } catch {
      setCopied("Select the text and copy it by hand");
    }
  }
  return (
    <div className={c.template}>
      <pre tabIndex={0} aria-label={label}><code>{text}</code></pre>
      <div className={c.row}>
        <button type="button" onClick={copy} aria-label={`Copy ${label}`}>Copy</button>
        <span role="status">{copied}</span>
      </div>
    </div>
  );
}
