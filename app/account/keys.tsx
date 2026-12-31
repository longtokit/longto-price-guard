"use client";

import { useState, type FormEvent } from "react";
import type { ApiKey, GuardedPrice, Plan } from "../../packages/sdk/src";
import s from "../_site/site.module.css";
import c from "./account.module.css";
import { day } from "./account";
import { api, CallError } from "./api";

type Call = <T>(method: string, path: string, body?: unknown) => Promise<T>;

type Fresh = { name: string; key: string } | null;

export function Keys({ keys, plan, feed, call, onChange, fresh, setFresh }: {
  keys: ApiKey[]; plan: Plan; feed: string; call: Call; onChange: () => Promise<unknown>; fresh: Fresh; setFresh: (k: Fresh) => void;
}) {
  const [name, setName] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const full = keys.length >= plan.keys;

  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const create = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const k = await call<ApiKey & { key: string }>("POST", "keys", { name });
      setFresh({ name: k.name, key: k.key }); // before the refresh: this is the only copy
      setName("");
      await onChange();
    });
  };
  const revoke = (k: ApiKey) => run(async () => {
    await call("DELETE", `keys/${encodeURIComponent(k.id)}`);
    setAsking(null);
    if (fresh && fresh.key.startsWith(k.prefix)) setFresh(null);
    await onChange();
  });

  return (
    <section className={c.block} id="keys" aria-labelledby="keys-title">
      <h2 id="keys-title">API keys</h2>
      {fresh && <NewKey key={fresh.key} name={fresh.name} secret={fresh.key} feed={feed} onDone={() => setFresh(null)} onUsed={onChange} />}

      {full ? (
        <p className={c.note}>
          The {plan.name} plan allows {plan.keys} {plan.keys === 1 ? "key" : "keys"}. Revoke {plan.keys === 1 ? "it" : "one"} to create another
          {plan.slug === "enterprise" ? "." : ", or choose a bigger plan below."}
        </p>
      ) : (
        <form className={c.form} onSubmit={create}>
          <label htmlFor="key-name">Name of the service that will use the key</label>
          <input id="key-name" required maxLength={60} placeholder="liquidation-bot" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
          <button className={s.primary} disabled={busy || !name.trim()}>Create key</button>
        </form>
      )}
      <p role="alert" className={c.error}>{error}</p>

      {keys.length > 0 && (
        <ul className={c.keys}>
          {keys.map((k, i) => (
            <li key={k.id}>
              <span><strong>{k.name}</strong>{i >= plan.keys && <em>Paused: above the {plan.name} plan&apos;s limit</em>}</span>
              <code>{k.prefix}…</code>
              <span className={c.date}>Created {day(k.created_at)}</span>
              {asking === k.id ? (
                <span className={c.confirm}>
                  <button className={c.danger} disabled={busy} onClick={() => revoke(k)}>Revoke now</button>
                  <button disabled={busy} onClick={() => setAsking(null)}>Keep</button>
                </span>
              ) : (
                <button aria-label={`Revoke ${k.name}`} onClick={() => setAsking(k.id)}>Revoke</button>
              )}
              {asking === k.id && <p>Services that use this key stop working at once. This cannot be undone.</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The full key, shown once, with a call to try it. */
function NewKey({ name, secret, feed, onDone, onUsed }: { name: string; secret: string; feed: string; onDone: () => void; onUsed: () => Promise<unknown> }) {
  const [copied, setCopied] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied("Copied");
    } catch {
      setCopied("Select the key and copy it by hand");
    }
  }
  async function test() {
    setBusy(true);
    try {
      const p = await api<GuardedPrice>("GET", `price/${encodeURIComponent(feed)}`, { token: secret });
      setResult({ ok: true, text: `It works. ${feed} is ${p.priceFloat.toFixed(5)}, from ${p.sourcesUsed} oracles.` });
    } catch (e) {
      const refused = e instanceof CallError && e.status === 409;
      setResult({ ok: refused, text: refused ? `The key works. The guard refuses ${feed} right now: ${e.code}.` : (e as Error).message });
    } finally {
      setBusy(false);
      onUsed().catch(() => {}); // the usage count; not worth an error
    }
  }

  return (
    <div className={c.fresh} role="status">
      <h3>Copy the key for {name} now</h3>
      <p>It is shown only once. Keep it on your server, not in browser code or a repository.</p>
      <code>{secret}</code>
      <div className={c.row}>
        <button className={s.primary} onClick={copy}>Copy key</button>
        <button className={s.secondary} disabled={busy} onClick={test}>{busy ? "Reading…" : "Test it (uses 1 call)"}</button>
        <button className={c.link} onClick={onDone}>I have saved it</button>
        <span>{copied}</span>
      </div>
      {result && <p className={result.ok ? c.good : c.error}>{result.text}</p>}
    </div>
  );
}
