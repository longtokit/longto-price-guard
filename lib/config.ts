import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Networks } from "@stellar/stellar-sdk";

/** Written by scripts/deploy.sh + scripts/setup.ts. Public data only (contract IDs, no secrets). */
export interface Deployment {
  network: "testnet";
  rpcUrl: string;
  feed: string; // guard feed name, e.g. "EURUSD"
  asset: string; // SEP-40 asset symbol each oracle uses, e.g. "EUR"
  guard: string;
  vault: string;
  mockA: string; // mock SEP-40 oracle, 14 decimals
  mockB: string; // mock SEP-40 oracle, 7 decimals
  reflector: string; // real Reflector testnet FX oracle
  chainlinkAdapter: string; // our SEP-40 adapter in front of the Chainlink proxy
  chainlinkProxy: string; // Chainlink DataFeedsProxy (testnet)
  chainlinkDataId: string; // 32-byte feed id, hex
  chainlinkFeedName: string; // e.g. "EURC/USD"
  chainlinkMaxAgeSecs: number; // per-source staleness limit (Chainlink heartbeat is 24 h)
  extraSources: { oracle: string; asset: string }[];
  demoPublic: string;
  maxAgeSecs: number;
  maxDeviationBps: number;
  minSources: number;
  /** Feed with real oracles only; missing until `npm run refeed` or `npm run setup` has set it. */
  live?: { feed: string; minSources: number; maxDeviationBps: number };
  feedTxs?: { feed: string; sources: number; hash: string }[];
  feedsUpdatedAt?: string;
  ltvBps: number;
  deployedAt: string;
}

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const DEFAULT_RPC = "https://soroban-testnet.stellar.org";
/** Reflector "Foreign Exchange Rates" oracle on testnet (SEP-40). Its crypto oracle is a different contract and has no EUR. */
export const REFLECTOR_TESTNET_FX = "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W";

/** Chainlink Data Feeds proxy on Stellar testnet (one contract serves every feed). */
export const CHAINLINK_TESTNET_PROXY = "CBUF6IADAWPWIDWRTHJNINKXHG2UTIQ6TU2F2HRAXWAI7OT3KJPKK6O4";
/** Chainlink feed ids (16 hex chars + 48 zeros). EURC/USD tracks EUR/USD; Chainlink has no EUR/USD feed on Stellar. */
export const CHAINLINK_FEEDS: Record<string, string> = {
  "EURC/USD": "01962615c3000332" + "0".repeat(48),
  "BTC/USD": "01a0b4d920000332" + "0".repeat(48),
};

export const DEPLOYMENT_PATH = join(process.cwd(), "deployments", "testnet.json");

export function loadDeployment(): Deployment | null {
  if (!existsSync(DEPLOYMENT_PATH)) return null;
  return JSON.parse(readFileSync(DEPLOYMENT_PATH, "utf8")) as Deployment;
}

export function requireDeployment(): Deployment {
  const d = loadDeployment();
  if (!d) throw new Error("No deployment found. Run `npm run deploy` first (see README).");
  return d;
}

export function rpcUrl(d?: Deployment | null): string {
  return process.env.STELLAR_RPC_URL || d?.rpcUrl || DEFAULT_RPC;
}

export const explorerTx = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const explorerContract = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
