import { readFileSync } from "node:fs";
import { join } from "node:path";
import { guideHref } from "../../lib/guide";
import { SITE_URL } from "../../lib/site";

export const dynamic = "force-static";

/** GET /examples.md: the code templates as plain Markdown, for agents. */
export function GET() {
  const text = readFileSync(join(process.cwd(), "docs", "document-stellar", "guide", "examples.md"), "utf8")
    .replace(/\]\(([\w-]+)\.md\)/g, (_, slug: string) => `](${guideHref(slug)})`)
    .replace(/\]\(\//g, `](${SITE_URL}/`);
  return new Response(text, { headers: { "content-type": "text/markdown; charset=utf-8" } });
}
