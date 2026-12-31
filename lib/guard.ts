import { Keypair } from "@stellar/stellar-sdk";
import type { Deployment } from "./config";
import { rpcUrl } from "./config";
import { addr, assetOther, i128, sym, u64 } from "./scval";
import { ContractCallError, invoke, read } from "./stellar";

export const PRICE_DECIMALS = 14;
export const SOURCE_STATUS = ["OK", "STALE", "MISSING", "INVALID", "OUTLIER"] as const;
export const GUARD_STATUS = ["OK", "NOT_ENOUGH_FRESH_SOURCES", "DIVERGENCE"] as const;
export type SourceStatusName = (typeof SOURCE_STATUS)[number];
export type GuardStatusName = (typeof GUARD_STATUS)[number];

/** Contract error codes -> readable reason (price_guard 1-4, guarded_vault 1-2 and 11-13). */
export const ERRORS: Record<number, string> = {
  1: "Feed not configured / invalid amount",
  2: "Not enough fresh oracle readings / invalid config",
  3: "Oracles disagree beyond the allowed deviation",
  4: "Invalid feed config",
  11: "Price guard unavailable",
  12: "Blocked: prices are stale (not enough fresh oracles)",
  13: "Blocked: oracles disagree (possible manipulation)",
};

export interface Reading {
  oracle: string;
  label: string;
  status: SourceStatusName;
  price: number | null;
  timestamp: number | null;
  ageSecs: number | null;
  deviationBps: number | null;
}

export interface Report {
  feed: string;
  status: GuardStatusName;
  median: number | null;
  /** Exact median as an integer string with 14 decimals (no float rounding). */
  medianRaw: string | null;
  freshCount: number;
  minSources: number;
  maxAgeSecs: number;
  maxDeviationBps: number;
  checkedAt: number;
  readings: Reading[];
}

interface RawReading {
  oracle: string;
  status: number;
  price: bigint;
  timestamp: bigint;
  deviation_bps: number;
}
interface RawReport {
  feed: string;
  status: number;
  median: bigint;
  fresh_count: number;
  checked_at: bigint;
  readings: RawReading[];
}

const toFloat = (v: bigint, decimals = PRICE_DECIMALS) => Number(v) / 10 ** decimals;

export function labelFor(d: Deployment, oracle: string): string {
  if (oracle === d.reflector) return "Reflector FX (testnet)";
  if (oracle === d.chainlinkAdapter) return `Chainlink ${d.chainlinkFeedName} (testnet)`;
  if (oracle === d.mockA) return "Mock oracle A (14 dec)";
  if (oracle === d.mockB) return "Mock oracle B (7 dec)";
  return "SEP-40 oracle";
}

/** Report of one feed, by default the sandbox feed used by the demo vault. */
export async function getReport(d: Deployment, feed = d.feed): Promise<Report> {
  const limits = d.live?.feed === feed ? d.live : d;
  const r = await read<RawReport>(rpcUrl(d), d.guard, "check", [sym(feed)]);
  const now = Number(r.checked_at);
  return {
    feed: r.feed,
    status: GUARD_STATUS[r.status] ?? "DIVERGENCE",
    median: r.median > 0n ? toFloat(r.median) : null,
    medianRaw: r.median > 0n ? r.median.toString() : null,
    freshCount: r.fresh_count,
    minSources: limits.minSources,
    maxAgeSecs: d.maxAgeSecs,
    maxDeviationBps: limits.maxDeviationBps,
    checkedAt: now,
    readings: r.readings.map((x) => {
      const has = x.price > 0n;
      const ts = Number(x.timestamp);
      return {
        oracle: x.oracle,
        label: labelFor(d, x.oracle),
        status: SOURCE_STATUS[x.status] ?? "INVALID",
        price: has ? toFloat(x.price) : null,
        timestamp: has ? ts : null,
        ageSecs: has ? now - ts : null,
        deviationBps: x.status === 0 || x.status === 4 ? x.deviation_bps : null,
      };
    }),
  };
}

/** Latest price from any SEP-40 oracle for the feed asset, or null. */
async function sep40Price(d: Deployment, oracle: string): Promise<{ price: number; timestamp: number } | null> {
  if (!oracle) return null;
  const url = rpcUrl(d);
  try {
    const decimals = await read<number>(url, oracle, "decimals");
    const data = await read<{ price: bigint; timestamp: bigint } | null>(url, oracle, "lastprice", [assetOther(d.asset)]);
    if (!data || data.price <= 0n) return null;
    let ts = Number(data.timestamp);
    if (ts > 100_000_000_000) ts = Math.floor(ts / 1000);
    return { price: toFloat(data.price, decimals), timestamp: ts };
  } catch {
    return null;
  }
}

/** Real Chainlink price through our adapter (the adapter calls the Chainlink proxy). */
export const getChainlinkPrice = (d: Deployment) => sep40Price(d, d.chainlinkAdapter);

/** Latest Reflector price for the feed asset, or null if it has none. */
export async function getReflectorPrice(d: Deployment): Promise<{ price: number; timestamp: number } | null> {
  const url = rpcUrl(d);
  try {
    const decimals = await read<number>(url, d.reflector, "decimals");
    const data = await read<{ price: bigint; timestamp: bigint } | null>(url, d.reflector, "lastprice", [
      assetOther(d.asset),
    ]);
    if (!data || data.price <= 0n) return null;
    let ts = Number(data.timestamp);
    if (ts > 100_000_000_000) ts = Math.floor(ts / 1000);
    return { price: toFloat(data.price, decimals), timestamp: ts };
  } catch {
    return null;
  }
}

export type Scenario = "healthy" | "stale" | "manipulated";

export interface TxRef {
  label: string;
  hash: string;
}

const scaled = (price: number, decimals: number) => BigInt(Math.round(price * 10 ** decimals));

/**
 * Drives the two mock oracles so the guard can be seen accepting and rejecting prices.
 * The base price comes from Reflector when it has one, so the healthy case tracks a real feed.
 */
export async function setScenario(d: Deployment, signer: Keypair, scenario: Scenario) {
  const url = rpcUrl(d);
  // Base the mocks on a real feed so the healthy case agrees with Chainlink / Reflector.
  const chainlink = await getChainlinkPrice(d);
  const reflector = chainlink ? null : await getReflectorPrice(d);
  const base = chainlink?.price ?? reflector?.price ?? 1.1;
  const baseSource = chainlink ? `Chainlink ${d.chainlinkFeedName}` : reflector ? "Reflector" : "fallback 1.1";
  const now = Math.floor(Date.now() / 1000) - 5;

  const plan: Record<Scenario, { a: [number, number]; b: [number, number] }> = {
    healthy: { a: [base, now], b: [base * 1.001, now] },
    stale: { a: [base, now - 3 * 3600], b: [base, now - 3 * 3600] },
    manipulated: { a: [base, now], b: [base * 1.25, now] },
  };
  const p = plan[scenario];
  const txs: TxRef[] = [];
  const a = await invoke(url, signer, d.mockA, "set_price", [
    assetOther(d.asset),
    i128(scaled(p.a[0], 14)),
    u64(p.a[1]),
  ]);
  txs.push({ label: "mock A set_price", hash: a.hash });
  const b = await invoke(url, signer, d.mockB, "set_price", [
    assetOther(d.asset),
    i128(scaled(p.b[0], 7)),
    u64(p.b[1]),
  ]);
  txs.push({ label: "mock B set_price", hash: b.hash });
  return { scenario, base, baseSource, txs };
}

export interface OpenResult {
  ok: boolean;
  hash?: string;
  maxBorrow?: number;
  price?: number;
  sourcesUsed?: number;
  errorCode?: number;
  reason?: string;
}

/** Calls GuardedVault.open(user, collateral). collateral is in whole units of the base asset. */
export async function openPosition(d: Deployment, signer: Keypair, collateral: number): Promise<OpenResult> {
  try {
    const r = await invoke<{ max_borrow: bigint; price: bigint; sources_used: number }>(
      rpcUrl(d),
      signer,
      d.vault,
      "open",
      [addr(signer.publicKey()), i128(scaled(collateral, 7))],
    );
    return {
      ok: true,
      hash: r.hash,
      maxBorrow: toFloat(r.value.max_borrow, 7),
      price: toFloat(r.value.price),
      sourcesUsed: r.value.sources_used,
    };
  } catch (e) {
    if (e instanceof ContractCallError) {
      // the vault re-throws guard errors as 11-13; prefer those over the guard's own code
      const code = e.codes.find((c) => c >= 11) ?? e.codes.at(-1);
      return { ok: false, errorCode: code, reason: (code && ERRORS[code]) || e.message };
    }
    throw e;
  }
}

export function demoSigner(): Keypair {
  const secret = process.env.DEMO_SECRET;
  if (!secret) throw new Error("DEMO_SECRET is not set (.env.local). Run `npm run deploy`.");
  return Keypair.fromSecret(secret);
}
