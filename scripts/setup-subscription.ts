/**
 * Helper for scripts/deploy-subscription.sh.
 *   token <native|usdc|C...>  prints the token contract id
 *   setup                     publishes the paid plans and writes deployments/subscription.testnet.json
 */
import { writeFileSync } from "node:fs";
import { Asset, StrKey, xdr } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, explorerContract, explorerTx, requireDeployment, rpcUrl } from "../lib/config";
import { loadEnvLocal } from "../lib/env";
import { demoSigner } from "../lib/guard";
import { i128, struct, u32 } from "../lib/scval";
import { SUBSCRIPTION_PATH, toUnits, type SubscriptionDeployment } from "../lib/service/chain";
import { PLANS } from "../lib/service/plans";
import { invoke, read } from "../lib/stellar";

/** Circle's USDC issuer on Stellar testnet. */
const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

function tokenId(t: string): string {
  if (t === "native") return Asset.native().contractId(NETWORK_PASSPHRASE);
  if (t === "usdc") return new Asset("USDC", USDC_ISSUER).contractId(NETWORK_PASSPHRASE);
  if (StrKey.isValidContract(t)) return t;
  throw new Error(`SUB_TOKEN must be native, usdc or a contract id, got "${t}"`);
}

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

async function setup() {
  loadEnvLocal();
  const url = rpcUrl(requireDeployment());
  const signer = demoSigner();
  if (signer.publicKey() !== env("ADMIN")) throw new Error("DEMO_SECRET in .env.local is not the deploying account");
  const contract = env("SUBSCRIPTION");
  const tokenDecimals = await read<number>(url, env("TOKEN_ID"), "decimals");
  for (const p of PLANS.filter((x) => x.id > 0)) {
    const r = await invoke(url, signer, contract, "set_plan", [
      u32(p.id),
      struct({ price: i128(toUnits(p.price, tokenDecimals)), seats: u32(p.keys), open: xdr.ScVal.scvBool(true) }),
    ]);
    console.log(`plan ${p.name}: ${p.price} per 30 days, ${p.keys} keys: ${explorerTx(r.hash)}`);
  }
  const t = env("SUB_TOKEN");
  const d: SubscriptionDeployment = {
    network: "testnet",
    contract,
    token: env("TOKEN_ID"),
    tokenLabel: t === "native" ? "XLM (testnet)" : t === "usdc" ? "USDC (testnet)" : t,
    tokenDecimals,
    treasury: env("TREASURY"),
    deployedAt: new Date().toISOString(),
  };
  writeFileSync(SUBSCRIPTION_PATH, JSON.stringify(d, null, 2) + "\n");
  console.log(`Wrote ${SUBSCRIPTION_PATH}\n${explorerContract(contract)}\nNext: npm run demo:subscription`);
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "token") console.log(tokenId(arg));
  else if (cmd === "setup") await setup();
  else throw new Error("Usage: setup-subscription.ts token <native|usdc|C...> | setup");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
