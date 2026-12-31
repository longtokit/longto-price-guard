"use client";

import { useCallback, useEffect, useState } from "react";
import { FREE } from "../../lib/service/plans";
import type { AccountInfo, ApiKey } from "../../packages/sdk/src";
import s from "../_site/site.module.css";
import c from "./account.module.css";
import { api, CallError } from "./api";
import { Checkout, type Billing } from "./checkout";
import { Connect } from "./connect";
import { Keys } from "./keys";
import { QuotaNotice } from "./quota-notice";
import { connect, signMessage, WalletError } from "./wallet";

export interface Session { account: string; token: string; expiresAt: number }

export const n = (x: number) => x.toLocaleString("en-US");
export const short = (a: string) => `${a.slice(0, 5)}…${a.slice(-4)}`;
export const day = (secs: number) => new Date(secs * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

// The login lasts one hour and is kept for this tab only, so a reload does not ask for a new signature.
const STORE = "price-guard-session";
function saved(): Session | null {
  try {
    const x = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as Session | null;
    return x && x.expiresAt > Date.now() / 1000 ? x : null;
  } catch {
    return null;
  }
}
function save(x: Session | null) {
  try {
    if (x) sessionStorage.setItem(STORE, JSON.stringify(x));
    else sessionStorage.removeItem(STORE);
  } catch {
    // storage is blocked: the login then lasts until the page is reloaded
  }
}

export function AccountPage({ feed, rpcUrl, billing }: { feed: string; rpcUrl: string; billing: Billing | null }) {
  const [session, setSession] = useState<Session | null>(null);
  const [info, setInfo] = useState<AccountInfo | null>(null);
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [step, setStep] = useState<"" | "connect" | "sign">("");
  const [error, setError] = useState<{ text: string; missing?: boolean } | null>(null);

  const signOut = useCallback((text?: string) => {
    save(null);
    setSession(null);
    setInfo(null);
    setKeys(null);
    setFresh(null);
    setError(text ? { text } : null);
  }, []);

  /** Runs a call that needs the login. An expired login goes back to the start. */
  const authed = useCallback(async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    try {
      return await api<T>(method, path, { token: session?.token, body });
    } catch (e) {
      if (e instanceof CallError && e.status === 401) signOut("Your login has ended. Sign in again to continue.");
      throw e;
    }
  }, [session, signOut]);

  const refresh = useCallback(async () => {
    const [i, k] = await Promise.all([authed<AccountInfo>("GET", "account"), authed<{ keys: ApiKey[] }>("GET", "keys")]);
    setInfo(i);
    setKeys(k.keys);
    return i;
  }, [authed]);

  useEffect(() => setSession(saved()), []);
  const load = useCallback(() => {
    setError(null);
    refresh().catch((e: Error) => {
      if (!(e instanceof CallError && e.status === 401)) setError({ text: e.message });
    });
  }, [refresh]);
  useEffect(() => { if (session) load(); }, [session, load]);
  // Coming back from the terminal or the agent: show the new count.
  useEffect(() => {
    if (!session) return;
    const back = () => { if (document.visibilityState === "visible") refresh().catch(() => {}); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [session, refresh]);

  async function signIn() {
    setError(null);
    try {
      setStep("connect");
      const account = await connect();
      setStep("sign");
      const { message } = await api<{ message: string }>("POST", "auth/challenge", { body: { account } });
      const signature = await signMessage(message, account);
      const login = await api<{ token: string; expiresAt: number }>("POST", "auth/login", { body: { account, message, signature } });
      const next = { account, ...login };
      save(next);
      setSession(next);
    } catch (e) {
      setError({ text: (e as Error).message, missing: e instanceof WalletError && e.missing });
    } finally {
      setStep("");
    }
  }

  if (!session) {
    return (
      <>
        <section className={s.intro}>
          <h1>Your API keys and plan</h1>
          <p>
            Sign in with your Stellar wallet. There is no email and no password: you sign a one-time message, which costs
            nothing and moves no funds.
          </p>
          <div className={s.actions}>
            <button className={s.primary} disabled={!!step} onClick={signIn}>
              {step === "connect" ? "Waiting for your wallet…" : step === "sign" ? "Sign the message in your wallet…" : "Sign in with wallet"}
            </button>
          </div>
          <div role="alert">
            {error && <p className={c.error}>{error.text}</p>}
            {error?.missing && (
              <p className={c.help}>
                Install <a href="https://varialwallet.com/" target="_blank" rel="noreferrer">Varial</a> (formerly
                Freighter) in a desktop browser, switch it to Testnet and reload this page. You can also{" "}
                <a href="/document/quickstart">create a key from code</a>.
              </p>
            )}
          </div>
        </section>
        <section className={s.section}>
          <ol className={s.steps}>
            <li><h3>Sign in</h3><p>The Free plan starts here: one key and {n(FREE.callsPerMonth)} calls a month, with no payment and no XLM.</p></li>
            <li><h3>Choose a plan</h3><p>Only if you need more. You sign one payment in your wallet, for yourself or for another account.</p></li>
            <li><h3>Create your keys</h3><p>One for each service. Revoke any of them at any time.</p></li>
          </ol>
        </section>
        <div className={c.end} />
      </>
    );
  }

  return (
    <>
      <section className={`${s.intro} ${c.top}`}>
        <h1>Your API keys and plan</h1>
        <p>
          Signed in as{" "}
          <a className="mono" href={`https://stellar.expert/explorer/testnet/account/${session.account}`} target="_blank" rel="noreferrer">{short(session.account)}</a>
          <button className={c.link} onClick={() => signOut()}>Sign out</button>
        </p>
      </section>

      {error && (
        <p className={`${c.block} ${c.error}`} role="alert">
          {error.text} <button className={c.link} onClick={load}>Try again</button>
        </p>
      )}
      {!info && !error && <p className={c.block}>Reading your plan from Stellar…</p>}

      {info && keys && (
        <>
          <section className={c.summary} aria-label="Your plan">
            <div>
              <h2>{info.plan.name}</h2>
              <p>{info.expiresAt ? `Active until ${day(info.expiresAt)}. It does not renew by itself.` : "No end date and no payment."}</p>
              <p><button className={c.link} onClick={load}>Refresh the numbers</button></p>
            </div>
            <dl>
              <div>
                <dt>Successful calls this month</dt>
                <dd className={c.count}>{n(info.usage.succeeded)}</dd>
              </div>
              <div>
                <dt>Refused by the guard</dt>
                <dd className={c.count}>{n(info.usage.refused)}</dd>
              </div>
              <div>
                <dt>Used of your monthly limit</dt>
                <dd>{n(info.usage.calls)} of {n(info.usage.limit)}</dd>
                <meter min={0} max={info.usage.limit} value={info.usage.calls} aria-label="Calls used this month" />
              </div>
              <div><dt>Calls per minute</dt><dd>{n(info.plan.callsPerMinute)}</dd></div>
              <div><dt>API keys</dt><dd>{Math.min(keys.length, info.plan.keys)} of {info.plan.keys}</dd></div>
              <div><dt>Incident history</dt><dd>{info.plan.incidentDays} {info.plan.incidentDays === 1 ? "day" : "days"}</dd></div>
            </dl>
            <p className={c.scope}>
              These numbers count calls made with the keys below. A key from <code>price-guard setup</code> belongs to the agent&apos;s
              own wallet and is counted there: see <code>npx price-guard status</code>.
            </p>
          </section>
          <QuotaNotice info={info} canBuy={!!billing} />
          <Keys keys={keys} plan={info.plan} feed={feed} call={authed} onChange={refresh} fresh={fresh} setFresh={setFresh} />
          <Connect fresh={fresh?.key ?? null} feed={feed} />
          {billing ? (
            <Checkout billing={billing} rpcUrl={rpcUrl} info={info} refresh={refresh} />
          ) : (
            <p className={c.block}>Paid plans are not deployed on this site yet. The Free plan works now.</p>
          )}
        </>
      )}
      <div className={c.end} />
    </>
  );
}
