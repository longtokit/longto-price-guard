/**
 * End-to-end subscription demo on testnet, through the SDK and the real HTTP handler:
 * an organisation's treasury pays on-chain for the organisation, which then logs in with its
 * Stellar key, creates an API key and reads a guarded price.
 * Usage: npm run demo:subscription   (after npm run deploy:subscription)
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { writeFileSync } from "node:fs";
import { Keypair, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, explorerTx, requireDeployment, rpcUrl } from "../lib/config";
import { loadEnvLocal } from "../lib/env";
import { demoSigner } from "../lib/guard";
import { stellarChain } from "../lib/service/chain";
import { handleV1 } from "../lib/service/http";
import { PriceGuardService } from "../lib/service/service";
import { SqliteStore } from "../lib/service/store";
import { server } from "../lib/stellar";
import { StellarPriceGuard, StellarPriceGuardAccount, StellarPriceGuardBilling, UnsafePriceError } from "../packages/sdk/src";

async function main() {
  loadEnvLocal();
  const url = rpcUrl(requireDeployment());
  const payer = demoSigner(); // plays the organisation's treasury
  const org = Keypair.random(); // new organisation account; never needs XLM
  const service = new PriceGuardService(new SqliteStore(":memory:"), stellarChain());

  const http = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks);
    const u = new URL(req.url!, "http://localhost");
    const r = await handleV1(
      new Request(u, { method: req.method, headers: req.headers as Record<string, string>, body: body.length ? body : undefined }),
      u.pathname.replace("/api/v1/stellar/", "").split("/"),
      service,
    );
    res.writeHead(r.status, Object.fromEntries(r.headers)).end(await r.text());
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;

  try {
    const billing = new StellarPriceGuardBilling({ baseUrl });
    const c = await billing.checkout({ payer: payer.publicKey(), account: org.publicKey(), plan: "team" });
    console.log(`1. Checkout: Team, ${c.total} ${c.token}, paid by ${payer.publicKey().slice(0, 6)}… for org ${org.publicKey().slice(0, 6)}…`);

    const tx = TransactionBuilder.fromXDR(c.xdr, NETWORK_PASSPHRASE);
    tx.sign(payer);
    const s = server(url);
    const sent = await s.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`Payment not accepted: ${sent.errorResult?.toXDR("base64")}`);
    const done = await s.pollTransaction(sent.hash, { attempts: 30 });
    if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new Error(`Payment failed: ${done.status} ${explorerTx(sent.hash)}`);
    console.log(`2. Paid on-chain: ${explorerTx(sent.hash)}`);

    const account = await StellarPriceGuardAccount.login({
      baseUrl,
      account: org.publicKey(),
      signMessage: (m) => Buffer.from(org.signMessage(m)).toString("base64"),
    });
    const info = await account.info();
    console.log(`3. Org logged in: plan ${info.plan.name}, until ${new Date(info.expiresAt! * 1000).toISOString()}`);
    if (info.plan.slug !== "team") throw new Error("The on-chain subscription was not picked up");

    const key = await account.createKey("risk-engine");
    const guard = new StellarPriceGuard({ baseUrl, apiKey: key.key });
    const { feed } = service.feeds()[0]; // the live feed when it is configured
    let result: string;
    try {
      const p = await guard.getPrice(feed);
      result = `${feed} = ${p.priceFloat} from ${p.sourcesUsed} oracles`;
    } catch (e) {
      if (!(e instanceof UnsafePriceError)) throw e;
      result = `${feed} refused: ${e.code}`;
    }
    console.log(`4. SDK getPrice: ${result}`);

    await account.revokeKey(key.id);
    const denied = await guard.getPrice(feed).then(() => "still works", (e) => e.code as string);
    console.log(`5. Key revoked, next call: ${denied}`);
    if (denied !== "INVALID_API_KEY") throw new Error("Revoked key was not rejected");

    writeFileSync(
      "deployments/subscription-demo-log.json",
      JSON.stringify({ at: new Date().toISOString(), payer: payer.publicKey(), org: org.publicKey(), plan: "team", tx: sent.hash, url: explorerTx(sent.hash), expiresAt: info.expiresAt, result }, null, 2) + "\n",
    );
    console.log("\nWrote deployments/subscription-demo-log.json");
  } finally {
    http.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
