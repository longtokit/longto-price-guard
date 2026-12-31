/**
 * Points the already deployed guard at the right oracles without redeploying anything:
 * checks that Chainlink and Reflector FX both have a price, then sets the sandbox and live feeds.
 * Usage: npm run refeed   (needs DEMO_SECRET, the guard's admin)
 */
import { writeFileSync } from "node:fs";
import { DEPLOYMENT_PATH, REFLECTOR_TESTNET_FX, explorerTx, requireDeployment } from "../lib/config";
import { loadEnvLocal } from "../lib/env";
import { LIVE_FEED, configureFeeds } from "../lib/feeds";
import { demoSigner, getChainlinkPrice, getReflectorPrice, getReport } from "../lib/guard";

async function main() {
  loadEnvLocal();
  const d = { ...requireDeployment(), reflector: process.env.REFLECTOR || REFLECTOR_TESTNET_FX, minSources: 3, live: LIVE_FEED };

  const [chainlink, reflector] = await Promise.all([getChainlinkPrice(d), getReflectorPrice(d)]);
  console.log(`Chainlink ${d.chainlinkFeedName}: ${chainlink?.price ?? "no price"}`);
  console.log(`Reflector FX ${d.asset}: ${reflector?.price ?? "no price"} (${d.reflector})`);
  if (!chainlink || !reflector) throw new Error("A real oracle has no price. Nothing was changed.");

  const txs = await configureFeeds(d, demoSigner());
  for (const t of txs) console.log(`set_feed ${t.feed} (${t.sources} sources): ${explorerTx(t.hash)}`);
  writeFileSync(DEPLOYMENT_PATH, JSON.stringify({ ...d, feedTxs: txs, feedsUpdatedAt: new Date().toISOString() }, null, 2) + "\n");

  const r = await getReport(d, LIVE_FEED.feed);
  console.log(`${LIVE_FEED.feed}: ${r.status}, median ${r.median}`);
  for (const x of r.readings) console.log(`  ${x.label.padEnd(32)} ${x.status.padEnd(8)} ${x.price ?? "-"}`);
  if (r.status !== "OK") throw new Error("The live feed is not OK. See the readings above.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
