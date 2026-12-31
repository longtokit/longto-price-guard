"use client";

import { useEffect } from "react";

/** Makes the Copy buttons that lib/guide.ts adds to every code block work. */
export function CopyCode() {
  useEffect(() => {
    const copy = async (e: MouseEvent) => {
      const button = (e.target as Element).closest<HTMLButtonElement>("button[data-copy]");
      if (!button) return;
      try {
        await navigator.clipboard.writeText(button.parentElement!.querySelector("code")!.textContent ?? "");
        button.textContent = "Copied";
      } catch {
        button.textContent = "Copy by hand";
      }
      setTimeout(() => { button.textContent = "Copy"; }, 2000);
    };
    document.addEventListener("click", copy);
    return () => document.removeEventListener("click", copy);
  }, []);
  return null;
}
