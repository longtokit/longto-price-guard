import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseEnv } from "node:util";

/** What one agent remembers. Lives in `.price-guard/`, which ignores itself in git. */
export interface State {
  url: string;
  /** Secret of the agent's own testnet wallet. Absent when STELLAR_SECRET is used. */
  secret?: string;
  key?: { id: string; name: string; value: string };
  /** A payment that was sent but not confirmed yet. */
  pending?: { hash: string; at: number };
}

/** The API key and address from a project's `.env`. Nothing else in that file is read, and the empty template is ignored. */
export function dotEnv(cwd: string): Record<string, string> {
  const f = join(cwd, ".env");
  if (!existsSync(f)) return {};
  const all = parseEnv(readFileSync(f, "utf8"));
  const { LPG_STELLAR_KEY: key, PRICE_GUARD_URL: url } = all;
  return { ...(key?.startsWith("lpg_stellar_") ? { LPG_STELLAR_KEY: key } : {}), ...(url ? { PRICE_GUARD_URL: url } : {}) };
}

const DIR = ".price-guard";

/** The nearest existing `.price-guard/` in this folder or above it, else one in this folder. */
export function storeDir(cwd: string, home = process.env.PRICE_GUARD_HOME): string {
  if (home) return resolve(cwd, home);
  for (let d = resolve(cwd); ; d = dirname(d)) {
    if (existsSync(join(d, DIR))) return join(d, DIR);
    if (dirname(d) === d) return resolve(cwd, DIR);
  }
}

export class Store {
  constructor(readonly dir: string) {}

  read(): State | null {
    const f = join(this.dir, "state.json");
    return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")) as State) : null;
  }

  write(s: State) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    writeFileSync(join(this.dir, ".gitignore"), "*\n");
    this.secretFile("state.json", JSON.stringify(s, null, 2) + "\n");
    if (s.key) this.secretFile("key.env", `LPG_STELLAR_KEY=${s.key.value}\nPRICE_GUARD_URL=${s.url}\n`);
  }

  private secretFile(name: string, text: string) {
    writeFileSync(join(this.dir, name), text, { mode: 0o600 });
  }
}
