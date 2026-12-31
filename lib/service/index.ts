import { stellarChain } from "./chain";
import { ApiError } from "./errors";
import { RedisStore } from "./redis-store";
import { PriceGuardService } from "./service";
import { SqliteStore, type Store } from "./store";

/** Pasted values often bring quotes, spaces or a line break along. */
const clean = (v?: string) => v?.trim().replace(/^["']|["']$/g, "").trim();

/** Redis when it is configured, else a local SQLite file. Serverless hosting needs Redis. */
export function openStore(): Store {
  const url = clean(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL);
  const token = clean(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN);
  if (url && token) {
    if (!/^https?:\/\/[^\s"']+$/.test(url)) {
      throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "KV_REST_API_URL must be the REST address, which starts with https://");
    }
    return new RedisStore(url, token);
  }
  if (process.env.VERCEL) {
    throw new ApiError(503, "STORAGE_NOT_CONFIGURED", "Set KV_REST_API_URL and KV_REST_API_TOKEN on this deployment");
  }
  return new SqliteStore(process.env.SERVICE_DB || ".data/service.db");
}

let cached: { service: PriceGuardService; store: Store } | null = null;

/** The service wired to Stellar testnet and its storage. One per process. */
export function getService() {
  if (!cached) {
    const chain = stellarChain();
    const store = openStore();
    cached = { store, service: new PriceGuardService(store, chain) };
  }
  return cached;
}
