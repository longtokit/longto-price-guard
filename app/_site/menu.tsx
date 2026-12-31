"use client";

import { useEffect, useRef, useState } from "react";
import s from "./site.module.css";

/** Navigation for small screens. Closes on a choice, on Escape and on a tap outside. */
export function Menu({ links, action }: { links: { href: string; label: string }[]; action: { href: string; label: string } }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  return (
    <div className={s.menu} ref={root}>
      <button ref={button} type="button" className={s.burger} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)}>
        <span /><span /><span />
      </button>
      <nav id="menu" aria-label="Menu" className={s.sheet} hidden={!open} onClick={(e) => { if ((e.target as Element).closest("a")) setOpen(false); }}>
        {links.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
        <a className={s.primary} href={action.href}>{action.label}</a>
      </nav>
    </div>
  );
}
