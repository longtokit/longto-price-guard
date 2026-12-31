import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { requireDeployment, rpcUrl } from "../config";
import { getReport, type Report } from "../guard";
import { addr, i128, u32 } from "../scval";
import { prepareUnsigned, read } from "../stellar";
import { ApiError } from "./errors";

/** Written by scripts/setup-subscription.ts. Public data only. */
export interface SubscriptionDeployment {
  network: "testnet";
  contract: string;
  token: string;
  tokenLabel: string;
  tokenDecimals: number;
  treasury: string;
  deployedAt: string;
}

export interface OnChainSubscription {
  plan: number;
  expiresAt: number;
}

export interface CheckoutRequest {
  payer: string;
  account: string;
  plan: number;
  periods: number;
  /** Total in whole token units; the contract refuses to charge more. */
  total: number;
}

/** Everything the service needs from Stellar. Tests replace it with a fake. */
export interface Chain {
  /** `live` feeds use real oracles only; the others include mocks. */
  feeds(): { feed: string; live: boolean }[];
  report(feed: string): Promise<Report>;
  subscription(account: string): Promise<OnChainSubscription | null>;
  checkout(r: CheckoutRequest): Promise<{ xdr: string; contract: string; token: string }>;
}

export const SUBSCRIPTION_PATH = join(process.cwd(), "deployments", "subscription.testnet.json");

export function loadSubscriptionDeployment(): SubscriptionDeployment | null {
  if (!existsSync(SUBSCRIPTION_PATH)) return null;
  return JSON.parse(readFileSync(SUBSCRIPTION_PATH, "utf8")) as SubscriptionDeployment;
}

export const toUnits = (amount: number, decimals: number) => BigInt(amount) * 10n ** BigInt(decimals);

export function stellarChain(): Chain {
  const d = requireDeployment();
  return {
    feeds: () => [...(d.live ? [{ feed: d.live.feed, live: true }] : []), { feed: d.feed, live: false }],
    report: (feed) => getReport(d, feed),
    async subscription(account) {
      const s = loadSubscriptionDeployment();
      if (!s) return null; // not deployed yet: everybody is on Free
      const r = await read<{ plan: number; expires_at: bigint } | null>(rpcUrl(d), s.contract, "subscription", [addr(account)]);
      return r ? { plan: r.plan, expiresAt: Number(r.expires_at) } : null;
    },
    async checkout(r) {
      const s = loadSubscriptionDeployment();
      if (!s) throw new ApiError(503, "BILLING_NOT_DEPLOYED", "Run `npm run deploy:subscription` first");
      const xdr = await prepareUnsigned(rpcUrl(d), r.payer, s.contract, "subscribe", [
        addr(r.payer),
        addr(r.account),
        u32(r.plan),
        u32(r.periods),
        i128(toUnits(r.total, s.tokenDecimals)),
      ]);
      return { xdr, contract: s.contract, token: s.tokenLabel };
    },
  };
}
