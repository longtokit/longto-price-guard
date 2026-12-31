// Reads one guarded price and shows how to stop when it is refused.
// More programs: https://stellar.longtokit.xyz/document/examples
import { StellarPriceGuard, UnsafePriceError } from "@longtokit/stellar";

if (!process.env.LPG_STELLAR_KEY) {
  console.error('No API key. Run "npx price-guard example" to see the right command.');
  process.exit(1);
}

const guard = new StellarPriceGuard({
  apiKey: process.env.LPG_STELLAR_KEY,
  baseUrl: process.env.PRICE_GUARD_URL,
});

try {
  const p = await guard.getPrice("EURUSD_LIVE");
  console.log("Price:", p.priceFloat, "from", p.sourcesUsed, "oracles");
  console.log("Calls left this month:", guard.quota?.remaining);
  // Your action goes here. For calculations use BigInt(p.price), with p.decimals decimals.
} catch (e) {
  if (!(e instanceof UnsafePriceError)) throw e;
  console.error("Refused, do not act:", e.code);
  process.exitCode = 3;
}
