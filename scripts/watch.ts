/**
 * Alert worker: checks the guard every WATCH_SECS (default 15), stores status changes and
 * sends signed webhooks. Run it next to the web server: npm run watch
 */
import { loadEnvLocal } from "../lib/env";
import { getService } from "../lib/service";
import { tickAll } from "../lib/service/watcher";

async function main() {
  loadEnvLocal();
  const every = Math.max(5, Number(process.env.WATCH_SECS) || 15) * 1000;
  const { service, store } = getService();
  console.log(`Watching ${service.feeds().map((f) => f.feed).join(", ")} every ${every / 1000}s`);

  for (;;) {
    for (const r of await tickAll(service, store)) {
      const at = new Date().toISOString();
      if ("error" in r) console.error(`${at} ${r.feed}: ${r.error}`);
      else if (r.incident) console.log(`${at} ${r.feed}: ${r.incident.previous ?? "start"} -> ${r.status} (webhooks: ${r.delivered} sent, ${r.failed} failed)`);
    }
    await new Promise((r) => setTimeout(r, every));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
