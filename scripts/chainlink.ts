/**
 * Reads Chainlink Data Feeds on Stellar testnet straight from the proxy (no deploy needed).
 * Usage: npm run chainlink            -> EURC/USD and BTC/USD
 *        npm run chainlink -- <hex>   -> any 32-byte data_id
 */
import { CHAINLINK_FEEDS, CHAINLINK_TESTNET_PROXY, DEFAULT_RPC } from "../lib/config";
import { bytes32, u32 } from "../lib/scval";
import { read } from "../lib/stellar";

async function main() {
  const proxy = process.env.CHAINLINK_PROXY || CHAINLINK_TESTNET_PROXY;
  const url = process.env.STELLAR_RPC_URL || DEFAULT_RPC;
  const arg = process.argv[2];
  const feeds: Record<string, string> = arg ? { custom: arg } : CHAINLINK_FEEDS;
  console.log(`Chainlink DataFeedsProxy ${proxy} (testnet)\n`);
  for (const [name, id] of Object.entries(feeds)) {
    try {
      const r = await read<{ answer: bigint; round_id: bigint; timestamp: bigint }>(url, proxy, "latest_round", [
        bytes32(id),
        u32(18),
      ]);
      const age = Math.round(Date.now() / 1000 - Number(r.timestamp));
      console.log(`${name.padEnd(9)} ${(Number(r.answer) / 1e18).toFixed(6).padStart(14)}  round ${r.round_id}  ${age}s old`);
    } catch (e) {
      console.log(`${name.padEnd(9)} no data (${(e as Error).message})  id ${id}`);
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
