import type { PriceGuardService } from "./service";
import type { Incident, Store } from "./store";
import { deliver } from "./webhooks";

export interface TickResult {
  status: string;
  incident: Incident | null;
  delivered: number;
  failed: number;
}

/** Reads the guard once; on a status change stores an incident and alerts paying accounts. */
export async function tick(
  service: PriceGuardService,
  store: Store,
  feed: string,
  send: typeof deliver = deliver,
): Promise<TickResult> {
  const r = await service.check(feed);
  await store.purgeUsage(r.checkedAt);
  const last = await store.lastIncident(feed);
  if (last?.status === r.status || (!last && r.status === "OK")) {
    return { status: r.status, incident: null, delivered: 0, failed: 0 };
  }
  const incident = await store.addIncident({ feed, status: r.status, previous: last?.status ?? null, median: r.medianRaw, at: r.checkedAt });
  const body = JSON.stringify({ type: "stellar.guard.status_changed", data: incident });

  const seen = new Map<string, number>();
  const results = await Promise.all(
    (await store.hooks()).map(async (h) => {
      const n = seen.get(h.account) ?? 0;
      seen.set(h.account, n + 1);
      try {
        const { plan } = await service.entitlement(h.account);
        if (n >= plan.webhooks) return null; // lapsed or downgraded
        return await send(h, body, r.checkedAt);
      } catch {
        return false;
      }
    }),
  );
  return {
    status: r.status,
    incident,
    delivered: results.filter((x) => x === true).length,
    failed: results.filter((x) => x === false).length,
  };
}

/** One check of every feed. A feed that cannot be read does not stop the others. */
export async function tickAll(service: PriceGuardService, store: Store) {
  return Promise.all(
    service.feeds().map(async ({ feed }) => {
      try {
        return { feed, ...(await tick(service, store, feed)) };
      } catch (e) {
        return { feed, error: (e as Error).message };
      }
    }),
  );
}
