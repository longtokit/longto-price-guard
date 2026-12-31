/**
 * Writes deployments/testnet.json, configures the guard's sandbox and live feeds (Chainlink, Reflector FX, any
 * EXTRA_SOURCES; the sandbox also gets the two mocks) and puts the mocks in the "healthy" state. Called by scripts/deploy.sh.
 *
 * EXTRA_SOURCES="CXXXX:EUR,CYYYY:EUR" adds more SEP-40 oracles.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { Keypair } from "@stellar/stellar-sdk";
import {
  CHAINLINK_FEEDS,
  CHAINLINK_TESTNET_PROXY,
  DEFAULT_RPC,
  DEPLOYMENT_PATH,
  REFLECTOR_TESTNET_FX,
  explorerTx,
  type Deployment,
} from "../lib/config";
import { LIVE_FEED, configureFeeds } from "../lib/feeds";
import { assetOther, bytes32 } from "../lib/scval";
import { invoke } from "../lib/stellar";
import { getChainlinkPrice, getReport, setScenario } from "../lib/guard";

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function main() {
  const extra = (process.env.EXTRA_SOURCES ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const [oracle, asset] = s.split(":");
      return { oracle, asset: asset || "EUR" };
    });

  const d: Deployment = {
    network: "testnet",
    rpcUrl: process.env.STELLAR_RPC_URL || DEFAULT_RPC,
    feed: process.env.FEED || "EURUSD",
    asset: process.env.ASSET || "EUR",
    guard: env("GUARD"),
    vault: env("VAULT"),
    mockA: env("MOCK_A"),
    mockB: env("MOCK_B"),
    reflector: process.env.REFLECTOR || REFLECTOR_TESTNET_FX,
    chainlinkAdapter: env("CHAINLINK_ADAPTER"),
    chainlinkProxy: process.env.CHAINLINK_PROXY || CHAINLINK_TESTNET_PROXY,
    chainlinkFeedName: process.env.CHAINLINK_FEED || "EURC/USD",
    chainlinkDataId: process.env.CHAINLINK_DATA_ID || CHAINLINK_FEEDS[process.env.CHAINLINK_FEED || "EURC/USD"],
    chainlinkMaxAgeSecs: Number(process.env.CHAINLINK_MAX_AGE_SECS || 90_000),
    extraSources: extra,
    demoPublic: env("ADMIN"),
    maxAgeSecs: Number(process.env.MAX_AGE_SECS || 900),
    maxDeviationBps: Number(process.env.MAX_DEVIATION_BPS || 200),
    minSources: Number(process.env.MIN_SOURCES || 3),
    live: LIVE_FEED,
    ltvBps: Number(process.env.LTV_BPS || 5000),
    deployedAt: new Date().toISOString(),
  };
  mkdirSync("deployments", { recursive: true });
  writeFileSync(DEPLOYMENT_PATH, JSON.stringify(d, null, 2) + "\n");
  console.log(`Wrote ${DEPLOYMENT_PATH}`);

  const signer = Keypair.fromSecret(env("DEMO_SECRET"));

  const map = await invoke(d.rpcUrl, signer, d.chainlinkAdapter, "set_data_id", [
    assetOther(d.asset),
    bytes32(d.chainlinkDataId),
  ]);
  console.log(`chainlink adapter: ${d.asset} -> ${d.chainlinkFeedName} (${d.chainlinkDataId.slice(0, 16)}…): ${explorerTx(map.hash)}`);
  const cl = await getChainlinkPrice(d);
  console.log(
    cl
      ? `  Chainlink ${d.chainlinkFeedName} = ${cl.price} (updated ${Math.round(Date.now() / 1000 - cl.timestamp)}s ago)`
      : `  WARNING: Chainlink returned no price for ${d.chainlinkDataId}. Check the data_id with: npm run chainlink`,
  );

  d.feedTxs = await configureFeeds(d, signer);
  writeFileSync(DEPLOYMENT_PATH, JSON.stringify(d, null, 2) + "\n");
  for (const t of d.feedTxs) console.log(`set_feed ${t.feed} (${t.sources} sources): ${explorerTx(t.hash)}`);

  const s = await setScenario(d, signer, "healthy");
  console.log(`Mocks seeded at ${s.base} (from ${s.baseSource})`);
  for (const t of s.txs) console.log(`  ${t.label}: ${explorerTx(t.hash)}`);

  const r = await getReport(d);
  console.log(`Guard status: ${r.status}, median ${r.median}, fresh ${r.freshCount}/${r.readings.length}`);
  for (const x of r.readings) console.log(`  ${x.label.padEnd(24)} ${x.status.padEnd(8)} ${x.price ?? "-"}`);
  console.log("\nDone. Next: npm run demo   (or npm run dev and open http://localhost:3000/dashboard)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
