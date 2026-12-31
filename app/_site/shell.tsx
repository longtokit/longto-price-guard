import type { ReactNode } from "react";
import { Menu } from "./menu";
import s from "./site.module.css";
import { ToTop } from "./to-top";

const LINKS = [
  { href: "/#how", label: "How it works" },
  { href: "/#features", label: "Features" },
  { href: "/#developers", label: "For developers" },
  { href: "/#plans", label: "Plans" },
  { href: "/document", label: "Docs" },
];
const MORE = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/account", label: "API keys" },
];

/** Navbar, page frame and footer shared by every page. */
export function Shell({ action, children }: { action: { href: string; label: string }; children: ReactNode }) {
  return (
    <div className={s.page}>
      <a className={s.skip} href="#main">Skip to content</a>
      <header className={s.nav}>
        <a className={s.brand} href="/">
          <img src="/brand/logo.svg" alt="Stellar Price Guard" width={196} height={28} />
        </a>
        <nav aria-label="Main">
          {LINKS.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
        </nav>
        <a className={s.primary} href={action.href}>{action.label}</a>
        <Menu links={[...LINKS, ...MORE]} action={action} />
      </header>
      <main id="main">{children}</main>
      <footer className={s.footer}>
        <img className={s.footmark} src="/brand/mark.svg" alt="" width={32} height={32} />
        <p>
          <strong>Stellar Price Guard</strong> is part of the <a href="https://longtokit.xyz">LongToKit</a> family.
          LongToKit checks the token. Stellar Price Guard checks the price.
        </p>
        <nav aria-label="Footer">
          <a href="/dashboard">Dashboard</a>
          <a href="/account">API keys</a>
          <a href="/document">Docs</a>
          <a href="/document/api">API</a>
          <a href="/pricing">Plans</a>
          <a href="mailto:use@longtokit.xyz">Email</a>
        </nav>
        <p>A guarded price is a risk signal, not financial advice.</p>
      </footer>
      <ToTop />
    </div>
  );
}
