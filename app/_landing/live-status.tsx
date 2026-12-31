"use client";

import { useEffect, useState } from "react";
import s from "../_site/site.module.css";

interface Report { feed: string; status: string; median: number | null; freshCount: number; minSources: number; readings: unknown[] }

/** One line with the contract's current answer. Prefers the live feed, falls back to the sandbox. */
export function LiveStatus() {
  const [report, setReport] = useState<Report | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/stellar/check", { cache: "no-store", signal: stop.signal })
      .then((r) => r.json())
      .then((j: { live?: Report | null; report?: Report }) => {
        const r = j.live ?? j.report;
        if (r) setReport(r);
        else setFailed(true);
      })
      .catch(() => { if (!stop.signal.aborted) setFailed(true); });
    return () => stop.abort();
  }, []);

  if (failed) return <p className={s.live}>The testnet contract cannot be read right now. The dashboard shows details.</p>;
  if (!report) return <p className={s.live}>Reading the testnet contract…</p>;

  const { feed, status, median, freshCount, minSources, readings } = report;
  const answer =
    status === "OK" && median !== null
      ? `accepted at ${median.toFixed(5)}, from ${freshCount} fresh oracles.`
      : status === "DIVERGENCE"
        ? "refused, because its oracles disagree."
        : `refused, because ${freshCount} of ${readings.length} oracles ${freshCount === 1 ? "is" : "are"} fresh and ${minSources} are needed.`;
  return (
    <p className={s.live} data-ok={status === "OK"}>
      On testnet right now, <code>{feed}</code> is {answer}
    </p>
  );
}
