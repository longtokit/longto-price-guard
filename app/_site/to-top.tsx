"use client";

import { useEffect, useState } from "react";
import s from "./site.module.css";

/** Appears after about one screen of scrolling. */
export function ToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const check = () => setShown(window.scrollY > window.innerHeight);
    check();
    window.addEventListener("scroll", check, { passive: true });
    return () => window.removeEventListener("scroll", check);
  }, []);

  function go() {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
    // This button is about to disappear: keep the keyboard at the start of the page.
    document.querySelector<HTMLElement>("header a")?.focus({ preventScroll: true });
  }

  if (!shown) return null;
  return (
    <button type="button" className={s.totop} aria-label="Back to top" onClick={go}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17V4M4 10l6-6 6 6" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg>
    </button>
  );
}
