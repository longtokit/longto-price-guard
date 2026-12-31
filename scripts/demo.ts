/**
 * End-to-end demo on testnet: healthy -> vault opens, manipulated -> blocked, stale -> blocked,
 * back to healthy. Prints explorer links and writes deployments/demo-log.json.
 * Usage: npm run demo   (needs DEMO_SECRET in .env.local, written by npm run deploy)
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { explorerTx, requireDeployment } from "../lib/config";
import { demoSigner, getReport, openPosition, setScenario, type Reading, type Scenario } from "../lib/guard";

if (!process.env.DEMO_SECRET && existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

export interface DemoLog {
  at: string;
  steps: Step[];
}

interface Step {
  scenario: Scenario;
  guard: string;
  median: number | null;
  readings: Pick<Reading, "label" | "status" | "price">[];
  vault: string;
  txs: { label: string; hash: string; url: string }[];
}

async function main() {
  const d = requireDeployment();
  const signer = demoSigner();
  const steps: Step[] = [];

  for (const scenario of ["healthy", "manipulated", "stale", "healthy"] as Scenario[]) {
    console.log(`\n=== ${scenario.toUpperCase()} ===`);
    const s = await setScenario(d, signer, scenario);
    const r = await getReport(d);
    console.log(`guard.check -> ${r.status} (median ${r.median ?? "-"}, fresh ${r.freshCount})`);
    for (const x of r.readings) {
      console.log(`  ${x.label.padEnd(24)} ${x.status.padEnd(8)} ${x.price ?? "-"}`);
    }
    const o = await openPosition(d, signer, 1000);
    const txs = s.txs.map((t) => ({ ...t, url: explorerTx(t.hash) }));
    let vault: string;
    if (o.ok && o.hash) {
      vault = `opened: max borrow ${o.maxBorrow} at ${o.price}`;
      txs.push({ label: "vault.open", hash: o.hash, url: explorerTx(o.hash) });
    } else {
      vault = `refused (#${o.errorCode}): ${o.reason}`;
    }
    console.log(`vault.open(1000 ${d.asset}) -> ${vault}`);
    for (const t of txs) console.log(`  ${t.label}: ${t.url}`);
    const readings = r.readings.map(({ label, status, price }) => ({ label, status, price }));
    steps.push({ scenario, guard: r.status, median: r.median, readings, vault, txs });
    const expected = { healthy: undefined, manipulated: 13, stale: 12 }[scenario];
    if (o.ok !== (expected === undefined) || (!o.ok && o.errorCode !== expected)) {
      throw new Error(`Unexpected result for "${scenario}": ${vault}`);
    }
  }

  writeFileSync("deployments/demo-log.json", JSON.stringify({ at: new Date().toISOString(), steps }, null, 2) + "\n");
  console.log("\nWrote deployments/demo-log.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
