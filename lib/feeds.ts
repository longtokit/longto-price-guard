import type { Keypair } from "@stellar/stellar-sdk";
import { rpcUrl, type Deployment } from "./config";
import { feedConfig, sym } from "./scval";
import { invoke } from "./stellar";

/** Feed made of real oracles only. The sandbox feed (`d.feed`) also has the two mocks. */
export const LIVE_FEED = { feed: "EURUSD_LIVE", minSources: 2, maxDeviationBps: 100 };

/** Writes both feeds to the guard. Returns the transactions. */
export async function configureFeeds(d: Deployment, signer: Keypair) {
  const real = [
    { oracle: d.chainlinkAdapter, asset: d.asset, maxAgeSecs: d.chainlinkMaxAgeSecs },
    { oracle: d.reflector, asset: d.asset },
    ...d.extraSources,
  ];
  const mocks = [d.mockA, d.mockB].map((oracle) => ({ oracle, asset: d.asset }));
  const set = (feed: string, sources: typeof real, maxDeviationBps: number, minSources: number) =>
    invoke(rpcUrl(d), signer, d.guard, "set_feed", [
      sym(feed),
      feedConfig({ sources, maxAgeSecs: d.maxAgeSecs, maxDeviationBps, minSources }),
    ]);
  const sandbox = await set(d.feed, [...real, ...mocks], d.maxDeviationBps, d.minSources);
  const live = await set(LIVE_FEED.feed, real, LIVE_FEED.maxDeviationBps, LIVE_FEED.minSources);
  return [
    { feed: d.feed, sources: real.length + mocks.length, hash: sandbox.hash },
    { feed: LIVE_FEED.feed, sources: real.length, hash: live.hash },
  ];
}
