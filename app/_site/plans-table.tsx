import { PLANS } from "../../lib/service/plans";
import s from "./site.module.css";

const n = (x: number) => x.toLocaleString("en-US");

/** Plan comparison, used on the landing page and on /pricing. */
export function PlansTable({ unit }: { unit: string }) {
  return (
    <div className={s.scroll}>
      <table className={`${s.table} ${s.plans}`}>
        <thead>
          <tr><td />{PLANS.map((p) => <th key={p.slug} scope="col">{p.name}<span>{p.audience}</span></th>)}</tr>
        </thead>
        <tbody>
          <tr className={s.price}>
            <th scope="row">Price for 30 days</th>
            {PLANS.map((p) => <td key={p.slug}>{p.price ? `${n(p.price)} ${unit}` : "Free"}</td>)}
          </tr>
          <tr><th scope="row">API keys</th>{PLANS.map((p) => <td key={p.slug}>{p.keys}</td>)}</tr>
          <tr><th scope="row">Calls per month</th>{PLANS.map((p) => <td key={p.slug}>{n(p.callsPerMonth)}</td>)}</tr>
          <tr><th scope="row">Calls per minute</th>{PLANS.map((p) => <td key={p.slug}>{n(p.callsPerMinute)}</td>)}</tr>
          <tr><th scope="row">Webhooks</th>{PLANS.map((p) => <td key={p.slug}>{p.webhooks || "None"}</td>)}</tr>
          <tr><th scope="row">Incident history</th>{PLANS.map((p) => <td key={p.slug}>{p.incidentDays} {p.incidentDays === 1 ? "day" : "days"}</td>)}</tr>
        </tbody>
      </table>
    </div>
  );
}
