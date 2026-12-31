/** Product plans. Prices and seats are written on-chain by scripts/setup-subscription.ts. */
export interface Plan {
  /** Plan id in the subscription contract; 0 = no subscription needed. */
  id: number;
  slug: "free" | "developer" | "team" | "enterprise";
  name: string;
  audience: string;
  /** Per 30 days, in whole units of the payment token (USD when the token is USDC). */
  price: number;
  /** Active API keys = seats. */
  keys: number;
  callsPerMonth: number;
  callsPerMinute: number;
  webhooks: number;
  incidentDays: number;
}

export const PLANS: readonly Plan[] = [
  { id: 0, slug: "free", name: "Free", audience: "Trying it out", price: 0, keys: 1, callsPerMonth: 5_000, callsPerMinute: 10, webhooks: 0, incidentDays: 1 },
  { id: 1, slug: "developer", name: "Developer", audience: "Individual builders", price: 29, keys: 2, callsPerMonth: 200_000, callsPerMinute: 120, webhooks: 1, incidentDays: 30 },
  { id: 2, slug: "team", name: "Team", audience: "Protocols and teams", price: 199, keys: 10, callsPerMonth: 2_000_000, callsPerMinute: 600, webhooks: 10, incidentDays: 90 },
  { id: 3, slug: "enterprise", name: "Enterprise", audience: "Organisations", price: 999, keys: 50, callsPerMonth: 20_000_000, callsPerMinute: 3_000, webhooks: 50, incidentDays: 365 },
];

export const FREE = PLANS[0];
export const planById = (id: number) => PLANS.find((p) => p.id === id);
export const planBySlug = (slug: string) => PLANS.find((p) => p.slug === slug);
