import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Marked } from "marked";

/** Pages of /document in reading order. Sources: docs/document-stellar/guide/<slug>.md */
export const GUIDE = [
  { slug: "index", title: "Overview", group: "Start" },
  { slug: "quickstart", title: "Quickstart", group: "Start" },
  { slug: "how-it-works", title: "How it works", group: "Start" },
  { slug: "examples", title: "Code templates", group: "Build" },
  { slug: "contract", title: "Use the contract", group: "Build" },
  { slug: "api", title: "HTTP API", group: "Build" },
  { slug: "sdk", title: "TypeScript SDK", group: "Build" },
  { slug: "agents", title: "Use with AI agents", group: "Build" },
  { slug: "webhooks", title: "Webhooks", group: "Build" },
  { slug: "plans", title: "Plans and payment", group: "Reference" },
  { slug: "limits", title: "Limits and security", group: "Reference" },
  { slug: "self-host", title: "Run your own", group: "Reference" },
] as const;

export const guideHref = (slug: string) => (slug === "index" ? "/document" : `/document/${slug}`);

/** Reads and renders one page. The Markdown is ours, so its HTML is trusted. */
export function guidePage(slug: string) {
  const i = GUIDE.findIndex((p) => p.slug === slug);
  if (i < 0) return null;
  const source = readFileSync(join(process.cwd(), "docs", "document-stellar", "guide", `${GUIDE[i].slug}.md`), "utf8");
  const marked = new Marked({
    walkTokens(t) {
      // `api.md#errors` works on GitHub; on the site it becomes /document/api#errors
      const m = t.type === "link" && (t.href as string).match(/^([\w-]+)\.md(#.*)?$/);
      if (m) t.href = guideHref(m[1]) + (m[2] ?? "");
    },
  });
  const html = (marked.parse(source, { async: false }) as string)
    // The same heading ids as on GitHub, so links to a section work in both places.
    .replace(/<h([23])>(.*?)<\/h\1>/g, (_, n, text: string) => `<h${n} id="${text.replace(/<.+?>|&.+?;/g, "").toLowerCase().replace(/[^\w -]/g, "").replaceAll(" ", "-")}">${text}</h${n}>`)
    .replaceAll("<pre>", '<div class="code"><button type="button" data-copy aria-live="polite">Copy</button><pre tabindex="0">')
    .replaceAll("</pre>", "</pre></div>")
    .replaceAll("<table>", '<div class="scroll"><table>')
    .replaceAll("</table>", "</table></div>");
  const description = source.split("\n").find((l) => l && !l.startsWith("#"))?.replace(/\[(.+?)\]\(.+?\)|[*`]/g, "$1") ?? "";
  return { ...GUIDE[i], html, description, previous: GUIDE[i - 1], next: GUIDE[i + 1] };
}
