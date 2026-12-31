import { existsSync, readFileSync } from "node:fs";

/** Loads .env.local for scripts (Next.js does this by itself). Existing variables win. */
export function loadEnvLocal(path = ".env.local") {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}
