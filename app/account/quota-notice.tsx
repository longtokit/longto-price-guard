import type { AccountInfo } from "../../packages/sdk/src";
import { n } from "./account";
import c from "./account.module.css";

/** Shown once 80% of the month's calls are used, while there is still time to act. */
export function QuotaNotice({ info: { plan, usage }, canBuy }: { info: AccountInfo; canBuy: boolean }) {
  const left = Math.max(0, usage.limit - usage.calls);
  if (left > usage.limit * 0.2) return null;
  const reset = new Date(usage.resetAt * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <section className={`${c.block} ${c.notice}`} aria-labelledby="quota-title">
      <h2 id="quota-title">{left === 0 ? "This month's calls are used up" : `${n(left)} calls left this month`}</h2>
      <p>
        {left === 0 ? "The API refuses every call" : "When they run out, the API refuses every call"} until the count starts again on{" "}
        {reset} (UTC){plan.slug === "enterprise" || !canBuy ? "" : ", or until you choose a bigger plan"}.
      </p>
      <p>
        {plan.slug === "enterprise"
          ? <><a href="mailto:use@longtokit.xyz">Write to us</a> if you need more. </>
          : canBuy && <><a href="#plan">See bigger plans</a> or </>}
        <a href="/document/examples#how-often-can-i-call">{plan.slug === "enterprise" || !canBuy ? "See how to use fewer calls" : "see how to use fewer calls"}</a>.
      </p>
    </section>
  );
}
