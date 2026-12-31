import { readFileSync } from "node:fs";
import { join } from "node:path";

export const dynamic = "force-static";

/** GET /skill.md: the agent instructions that `price-guard skill` installs. */
export function GET() {
  return new Response(readFileSync(join(process.cwd(), "packages", "cli", "skill", "SKILL.md"), "utf8"), {
    headers: { "content-type": "text/markdown; charset=utf-8" },
  });
}
