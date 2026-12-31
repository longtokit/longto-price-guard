"use client";

import { useState, type FormEvent } from "react";
import { PLANS } from "../../lib/service/plans";
import type { AccountInfo, Checkout as Prepared } from "../../packages/sdk/src";
import s from "../_site/site.module.css";
import c from "./account.module.css";
import { day, n, short } from "./account";
import { api, CallError, submitPayment } from "./api";
import { signTransaction } from "./wallet";

export interface Billing { contract: string; unit: string }

type State =
  | { at: "choose" }
  | { at: "review"; order: Order }
  | { at: "signing" | "sending"; order: Order; hash?: string }
  | { at: "waiting" | "done" | "slow"; order: Order; hash: string }
  | { at: "unknown"; order: Order; hash?: string };
interface Order extends Prepared { account: string }

const PAID = PLANS.filter((p) => p.price > 0);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The three steps of a subscription: ask for the payment, sign and submit it, create keys. */
export function Checkout({ billing, rpcUrl, info, refresh }: { billing: Billing; rpcUrl: string; info: AccountInfo; refresh: () => Promise<AccountInfo> }) {
  const [plan, setPlan] = useState<string>(info.plan.price > 0 ? info.plan.slug : "developer");
  const [periods, setPeriods] = useState(1);
  const [other, setOther] = useState(false);
  const [target, setTarget] = useState("");
  const [state, setState] = useState<State>({ at: "choose" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; fund?: boolean } | null>(null);

  const payer = info.account;
  const chosen = PAID.find((p) => p.slug === plan)!;
  const now = state.at === "choose" ? 1 : state.at === "waiting" || state.at === "done" || state.at === "slow" ? 3 : 2;

  async function prepare(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const account = other ? target.trim() : payer;
      const order = await api<Prepared>("POST", "checkout", { body: { payer, account, plan, periods } });
      if (order.needsAccountSignature) {
        throw new Error("That account is on another active plan. Only its owner can change it: sign in with that account and pay from there.");
      }
      setState({ at: "review", order: { ...order, account } });
    } catch (e) {
      setError({ text: (e as Error).message, fund: e instanceof CallError && e.code === "CHECKOUT_FAILED" });
    } finally {
      setBusy(false);
    }
  }

  async function pay(order: Order) {
    setError(null);
    setState({ at: "signing", order });
    let signed: string;
    try {
      signed = await signTransaction(order.xdr, payer);
    } catch (e) {
      setState({ at: "review", order });
      setError({ text: `${(e as Error).message} Nothing was paid.` });
      return;
    }
    setState({ at: "sending", order });
    let hash: string | undefined;
    const result = await submitPayment(rpcUrl, signed, (h) => {
      hash = h;
      setState({ at: "sending", order, hash: h });
    });
    if (result === "failed") {
      setState({ at: "choose" });
      setError({ text: "Stellar did not accept the payment, so the plan was not bought. A prepared payment is valid for five minutes: prepare it again." });
      return;
    }
    if (result === "unknown" || !hash) {
      setState({ at: "unknown", order, hash });
      return;
    }
    if (order.account !== payer) {
      setState({ at: "done", order, hash });
      return;
    }
    // The API caches a subscription for up to 30 seconds.
    setState({ at: "waiting", order, hash });
    for (let i = 0; i < 15; i++) {
      const next = await refresh().catch(() => null);
      if (next && next.plan.slug === order.plan && next.expiresAt !== info.expiresAt) {
        setState({ at: "done", order, hash });
        return;
      }
      await wait(3000);
    }
    setState({ at: "slow", order, hash });
  }

  const order = state.at === "choose" ? null : state.order;
  const hash = "hash" in state ? state.hash : undefined;
  const self = order?.account === payer;

  // Shown inside the step it belongs to.
  const problem = error && (
    <div role="alert">
      <p className={c.error}>{error.text}</p>
      {error.fund && billing.unit.startsWith("XLM") && (
        <p>
          <a href={`https://friendbot.stellar.org/?addr=${payer}`} target="_blank" rel="noreferrer">Get free test XLM for this account</a>, then prepare the payment again.
        </p>
      )}
    </div>
  );

  return (
    <section className={c.block} id="plan" aria-labelledby="plan-title">
      <h2 id="plan-title">{info.plan.price > 0 ? "Extend or change your plan" : "Get a bigger plan"}</h2>
      <p className={c.note}>
        Subscriptions live in{" "}
        <a href={`https://stellar.expert/explorer/testnet/contract/${billing.contract}`} target="_blank" rel="noreferrer">a contract on Stellar</a>,
        so anyone can check who is active and until when.
      </p>

      <ol className={c.flow}>
        <li aria-current={now === 1 ? "step" : undefined}>
          <h3>Ask for the payment</h3>
          {order ? (
            <p>
              {PLANS.find((p) => p.slug === order.plan)?.name} for {order.periods * 30} days: <strong>{n(order.total)} {order.token}</strong>, for{" "}
              {self ? "your account" : <code>{short(order.account)}</code>}.
              {state.at === "review" && <button className={c.link} onClick={() => { setState({ at: "choose" }); setError(null); }}>Change</button>}
            </p>
          ) : (
            <form onSubmit={prepare}>
              <fieldset className={c.plans}>
                <legend>Plan</legend>
                {PAID.map((p) => (
                  <label key={p.slug}>
                    <input type="radio" name="plan" value={p.slug} checked={plan === p.slug} onChange={() => setPlan(p.slug)} />
                    <strong>{p.name}</strong>
                    <span>{n(p.price)} {billing.unit} for 30 days</span>
                    <span>{p.keys} keys, {n(p.callsPerMonth)} calls a month, {p.webhooks} {p.webhooks === 1 ? "webhook" : "webhooks"}</span>
                  </label>
                ))}
              </fieldset>
              <div className={c.form}>
                <label htmlFor="periods">Length</label>
                <select id="periods" value={periods} onChange={(e) => setPeriods(Number(e.target.value))}>
                  {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{(i + 1) * 30} days</option>)}
                </select>
              </div>
              <label className={c.check}>
                <input type="checkbox" checked={other} onChange={(e) => setOther(e.target.checked)} /> Pay for another account
              </label>
              {other && (
                <div className={c.form}>
                  <label htmlFor="target">Account that will manage the keys</label>
                  <input id="target" className={c.wide} required pattern="\s*G[A-Z2-7]{55}\s*" title="A Stellar public key: G and 55 more characters" placeholder="G…" autoComplete="off" spellCheck={false} value={target} onChange={(e) => setTarget(e.target.value)} />
                </div>
              )}
              {!other && info.plan.price > 0 && (
                <p>
                  {plan === info.plan.slug
                    ? `The new time is added after ${day(info.expiresAt!)}.`
                    : `The time left on ${info.plan.name} is converted by value to ${chosen.name}.`}
                </p>
              )}
              <button className={s.primary} disabled={busy}>{busy ? "Preparing…" : `Prepare payment of ${n(chosen.price * periods)} ${billing.unit}`}</button>
              {problem}
            </form>
          )}
        </li>

        <li aria-current={now === 2 ? "step" : undefined}>
          <h3>Sign and submit it</h3>
          {state.at === "choose" && <p>You check the payment in your own wallet before anything is paid.</p>}
          {state.at === "review" && (
            <>
              <p>Your wallet <code>{short(payer)}</code> pays {n(state.order.total)} {state.order.token} plus the network fee. The contract has no refund function.</p>
              <button className={s.primary} onClick={() => pay(state.order)}>Sign and pay {n(state.order.total)} {state.order.token}</button>
              {problem}
            </>
          )}
          {state.at === "signing" && <p role="status">Check the payment in your wallet…</p>}
          {state.at === "sending" && <p role="status">Waiting for Stellar to confirm the payment…</p>}
          {state.at === "unknown" && (
            <p role="alert" className={c.error}>
              Stellar has not confirmed the payment yet. It can still go through, so do not pay again.{" "}
              {hash ? "Check the transaction" : "Check your account in the explorer"} and reload this page in a few minutes.
            </p>
          )}
          {now === 3 && <p>Paid.</p>}
          {hash && <a href={`https://stellar.expert/explorer/testnet/tx/${hash}`} target="_blank" rel="noreferrer">View transaction {hash.slice(0, 8)}</a>}
        </li>

        <li aria-current={now === 3 ? "step" : undefined}>
          <h3>Create your keys</h3>
          {now < 3 && <p>A new payment can take 30 seconds to appear.</p>}
          {state.at === "waiting" && <p role="status">Waiting for your new plan to appear. This can take 30 seconds…</p>}
          {state.at === "slow" && <p role="status">The payment is confirmed, but the plan is not visible yet. Reload this page in a minute. Do not pay again.</p>}
          {state.at === "done" && (
            <>
              <p role="status" className={c.good}>
                {self ? `${info.plan.name} is active until ${day(info.expiresAt!)}.` : `The plan is paid. ${short(state.order.account)} can now sign in here and create its keys.`}
              </p>
              <div className={c.row}>
                {self && <a className={s.primary} href="#keys">Create a key</a>}
                <button className={s.secondary} onClick={() => setState({ at: "choose" })}>Make another payment</button>
              </div>
            </>
          )}
        </li>
      </ol>
    </section>
  );
}
