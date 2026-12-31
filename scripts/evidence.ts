/**
 * Copies the results in deployments/*.json into the documents, between the
 * `<!-- evidence:start -->` and `<!-- evidence:end -->` markers, so no hash is typed by hand.
 * Usage: npm run evidence
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { explorerContract, explorerTx, requireDeployment } from "../lib/config";
import type { SubscriptionDeployment } from "../lib/service/chain";
import type { DemoLog } from "./demo";

const json = <T>(path: string): T | null => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null);
const tx = (hash: string) => `[\`${hash.slice(0, 8)}…\`](${explorerTx(hash)})`;
const contract = (id: string) => `[\`${id}\`](${explorerContract(id)})`;

function replaceBlock(path: string, body: string) {
  if (!existsSync(path)) return console.log(`skipped ${path} (not here)`);
  const s = readFileSync(path, "utf8");
  const re = /<!-- evidence:start -->[\s\S]*?<!-- evidence:end -->/;
  if (!re.test(s)) throw new Error(`${path} has no evidence markers`);
  writeFileSync(path, s.replace(re, () => `<!-- evidence:start -->\n${body.trim()}\n<!-- evidence:end -->`));
  console.log(`updated ${path}`);
}

const d = requireDeployment();
const log = json<DemoLog>("deployments/demo-log.json");
const sub = json<SubscriptionDeployment>("deployments/subscription.testnet.json");
const paid = json<{ at: string; tx: string; plan: string; result: string }>("deployments/subscription-demo-log.json");
if (!log?.steps[0]?.readings || !d.live || !d.feedTxs) throw new Error("Run `npm run refeed` and `npm run demo` first");

const [healthy, manipulated, stale] = log.steps;
const contracts = [
  ["price_guard", d.guard],
  ["guarded_vault", d.vault],
  ["chainlink_adapter", d.chainlinkAdapter],
  ...(sub ? [["subscription", sub.contract]] : []),
  ["mock_oracle A (14 dec)", d.mockA],
  ["mock_oracle B (7 dec)", d.mockB],
  ["Chainlink DataFeedsProxy (real)", d.chainlinkProxy],
  ["Reflector FX (real)", d.reflector],
];
const readings = (s: DemoLog["steps"][number]) =>
  s.readings.map((r) => `${r.label.split(" (")[0]}: ${r.status}${r.price === null ? "" : ` ${r.price.toFixed(5)}`}`).join("<br>");

replaceBlock(
  "README.md",
  `
| Contract | ID |
|---|---|
${contracts.map(([n, id]) => `| ${n} | ${contract(id)} |`).join("\n")}

Feeds: ${d.feedTxs.map((t) => `\`${t.feed}\` with ${t.sources} sources ${tx(t.hash)}`).join(" · ")}

\`npm run demo\` on ${log.at.slice(0, 10)}, vault asked to open a 1000 EUR position each time:

| Step | Readings | Guard | Vault | Transactions |
|---|---|---|---|---|
${log.steps.map((s) => `| ${s.scenario} | ${readings(s)} | \`${s.guard}\` | ${s.vault} | ${s.txs.map((t) => tx(t.hash)).join(" ")} |`).join("\n")}

Refused calls fail in simulation, so they have no transaction hash: the unsafe action is never submitted. Run \`npm run demo\` to repeat them.

${paid ? `Subscription: a treasury paid for another account's ${paid.plan} plan ${tx(paid.tx)}. The account then created an API key and read a price: ${paid.result}.` : "Subscription contract: not deployed yet, every account is on the Free plan."}
`,
);

// The next two files live next to the repository, not in it, and are skipped when missing.
const open = healthy.txs.find((t) => t.label === "vault.open")!;
const claims = `
| Claim | Evidence |
|---|---|
| Two real oracles agree on a live price | Feed \`${d.live.feed}\`, set in ${tx(d.feedTxs[1].hash)} |
| It accepts a healthy price | Vault opens a position ${tx(open.hash)} |
| It refuses a source moved by 25% | \`${manipulated.guard}\` after ${tx(manipulated.txs[1].hash)}. The refusal is in simulation, so it has no transaction: repeat it with \`npm run demo\` |
| It refuses when too few sources are fresh | \`${stale.guard}\` after ${tx(stale.txs[0].hash)} |
${paid && sub ? `| A treasury can pay for a team | Payment ${tx(paid.tx)} on contract ${contract(sub.contract)} |` : "| A treasury can pay for a team | `contracts/subscription`, 9 tests. Not deployed yet |"}
| One broken oracle cannot stop it | Test \`broken_oracle_does_not_break_guard\` |
| The code is tested | \`npm run test:contracts\` and \`npm test\`, both offline |
`;
replaceBlock("../docs/document-stellar/marketing/judges-brief.md", claims);
replaceBlock("../document/business-plan/hackathon-submission.md", claims);
