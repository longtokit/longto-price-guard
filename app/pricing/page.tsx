import type { Metadata } from "next";
import { explorerContract } from "../../lib/config";
import { loadSubscriptionDeployment } from "../../lib/service/chain";
import { PlansTable } from "../_site/plans-table";
import { Shell } from "../_site/shell";
import s from "../_site/site.module.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "API plans · Stellar Price Guard",
  description: "Free and prepaid plans for the hosted API. The guard contract is free for on-chain callers.",
  alternates: { canonical: "/pricing" },
};

const STEPS = [
  ["Ask for the payment", <>Call <code>POST /api/v1/stellar/checkout</code> with the payer, the account and the plan. You get an unsigned transaction.</>],
  ["Sign and submit it", "The payer signs with their own wallet and submits the transaction to Stellar."],
  ["Create your keys", "The account logs in and creates its API keys. A new payment can take 30 seconds to appear."],
] as const;

const TERMS = [
  ["No automatic renewal", "Every payment needs a signature. Paying early adds time to the end."],
  ["Change plan at any time", "Unused time is converted by value to the new plan."],
  ["When a plan ends", "The account returns to Free. Its oldest key keeps working, and the others stop until you renew."],
  ["No custody and no refunds", "Tokens go straight to the treasury. The contract has no refund function."],
];

export default function Pricing() {
  const sub = loadSubscriptionDeployment();
  return (
    <Shell action={{ href: "/account", label: "Get an API key" }}>
      <section className={s.intro}>
        <h1>Plans for the hosted API</h1>
        <p>
          The guard contract is free for on-chain callers. The API adds keys, quotas, incident history and signed
          alerts. Prices are for 30 days, prepaid on-chain.
          {!sub && " Only the Free plan is active here today; paid plans are not deployed yet."}
        </p>
      </section>

      <section className={s.block} aria-label="Compare plans">
        <PlansTable unit={sub?.tokenLabel ?? "USDC"} />
      </section>

      <section className={s.section}>
        <div className={s.head}>
          <h2>How to subscribe</h2>
          <p>
            {sub ? (
              <>Subscriptions live in <a href={explorerContract(sub.contract)} target="_blank" rel="noreferrer">a contract on Stellar</a>, so anyone can check who is active and until when.</>
            ) : (
              "This is how it works once paid plans are deployed. The Free plan needs only a login."
            )}
          </p>
        </div>
        <ol className={s.steps}>
          {STEPS.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
        </ol>
        {sub && (
          <>
            <p>You can do all three steps on one page with a browser wallet, or call the API from your own code.</p>
            <div className={s.actions}>
              <a className={s.primary} href="/account">Subscribe with a wallet</a>
              <a className={s.secondary} href="/document/plans">Use the API</a>
            </div>
          </>
        )}
      </section>

      <section className={s.section}>
        <div className={s.feature}>
          <div>
            <h3>Good to know</h3>
            <p>The payer and the account can be different, so a treasury can pay for the team that runs the bots.</p>
            <a href="/document/plans">Read about payment</a>
          </div>
          <dl>
            {TERMS.map(([t, text]) => <div key={t}><dt>{t}</dt><dd>{text}</dd></div>)}
          </dl>
        </div>
      </section>

      <section className={s.closing}>
        <h2>Start on the Free plan</h2>
        <p>No payment and no XLM needed.</p>
        <div className={s.actions}>
          <a className={s.primary} href="/account">Get an API key</a>
          <a className={s.secondary} href="/openapi.stellar.json">Open the API spec</a>
        </div>
      </section>
    </Shell>
  );
}
