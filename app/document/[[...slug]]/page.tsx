import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GUIDE, guideHref, guidePage } from "../../../lib/guide";
import { Shell } from "../../_site/shell";
import { CopyCode } from "../copy";
import "../document.css";

type Props = { params: Promise<{ slug?: string[] }> };

export const dynamicParams = false;
export const generateStaticParams = () => GUIDE.map((p) => ({ slug: p.slug === "index" ? [] : [p.slug] }));

const load = async ({ params }: Props) => guidePage(((await params).slug ?? ["index"]).join("/"));

export async function generateMetadata(props: Props): Promise<Metadata> {
  const p = await load(props);
  return p
    ? { title: `${p.title} · Stellar Price Guard docs`, description: p.description, alternates: { canonical: guideHref(p.slug) } }
    : {};
}

function Pages({ current }: { current: string }) {
  return ["Start", "Build", "Reference"].map((g) => (
    <div key={g}>
      <p>{g}</p>
      {GUIDE.filter((x) => x.group === g).map((x) => (
        <a key={x.slug} href={guideHref(x.slug)} aria-current={x.slug === current ? "page" : undefined}>{x.title}</a>
      ))}
    </div>
  ));
}

export default async function DocumentPage(props: Props) {
  const p = await load(props);
  if (!p) notFound();
  return (
    <Shell action={{ href: "/dashboard", label: "Open dashboard" }}>
      <div className="doc">
        <nav className="doc-nav" aria-label="Documentation"><Pages current={p.slug} /></nav>
        {/* Small screens: the same list, closed until needed */}
        <details className="doc-menu">
          <summary>All docs pages</summary>
          <nav className="doc-nav" aria-label="Documentation"><Pages current={p.slug} /></nav>
        </details>
        <div className="doc-main">
          <CopyCode />
          <article dangerouslySetInnerHTML={{ __html: p.html }} />
          <nav className="doc-foot" aria-label="Previous and next page">
            {p.previous ? <a href={guideHref(p.previous.slug)}>Previous: {p.previous.title}</a> : <span />}
            {p.next && <a href={guideHref(p.next.slug)}>Next: {p.next.title}</a>}
          </nav>
        </div>
      </div>
    </Shell>
  );
}
