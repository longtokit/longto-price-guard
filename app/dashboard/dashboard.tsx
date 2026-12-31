"use client";

import { useCallback, useEffect, useState } from "react";
import s from "../_site/site.module.css";
import c from "./dashboard.module.css";

type SourceStatus = "OK" | "STALE" | "MISSING" | "INVALID" | "OUTLIER";
type GuardStatus = "OK" | "NOT_ENOUGH_FRESH_SOURCES" | "DIVERGENCE";

interface Reading {
  oracle: string;
  label: string;
  status: SourceStatus;
  price: number | null;
  ageSecs: number | null;
  deviationBps: number | null;
}
interface Report {
  feed: string;
  status: GuardStatus;
  median: number | null;
  freshCount: number;
  minSources: number;
  maxAgeSecs: number;
  maxDeviationBps: number;
  readings: Reading[];
}
interface Deployment {
  guard: string;
  vault: string;
  feed: string;
  asset: string;
  ltvBps: number;
}
interface CheckResponse {
  deployed: boolean;
  deployment?: Deployment;
  report?: Report;
  live?: Report | null;
  reflector?: { price: number; timestamp: number } | null;
  error?: string;
}
interface LogLine {
  at: string;
  text: string;
  tone: "ok" | "bad" | "info";
  hashes?: { label: string; hash: string }[];
}

const tx = (h: string) => `https://stellar.expert/explorer/testnet/tx/${h}`;
const ct = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
const short = (s: string) => `${s.slice(0, 5)}…${s.slice(-4)}`;
const fmt = (n: number | null, d = 5) => (n === null ? "—" : n.toFixed(d));
const age = (s: number | null) =>
  s === null ? "—" : s < 120 ? `${s}s` : s < 7200 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;

const NOTE: Record<SourceStatus, string> = {
  OK: "", STALE: "", OUTLIER: "", MISSING: "No price for this asset", INVALID: "Call failed or bad value",
};
const STATUS_LABEL: Record<SourceStatus, string> = {
  OK: "OK", STALE: "Stale", MISSING: "Missing", INVALID: "Invalid", OUTLIER: "Outlier",
};

const SCENARIOS = [
  ["healthy", "Healthy"],
  ["stale", "Make stale"],
  ["manipulated", "Manipulate +25%"],
] as const;

/** Each oracle on one scale around the median, then the guard's answer. */
function FeedReport({ report }: { report: Report }) {
  const { status, median, readings, freshCount, minSources, maxDeviationBps, maxAgeSecs } = report;
  const limit = maxDeviationBps / 100;
  const range = limit * 2.5; // percent shown on each side of the median
  const at = (pct: number) => `${((Math.max(-range, Math.min(range, pct)) + range) / (2 * range)) * 100}%`;
  const ok = status === "OK" && median !== null;
  return (
    <>
      <ul>
        {readings.map((r) => {
          const shift = r.price !== null && median ? (r.price / median - 1) * 100 : null;
          const detail = [
            r.ageSecs !== null && `${age(r.ageSecs)} old`,
            r.deviationBps !== null && `${(r.deviationBps / 100).toFixed(2)}% off`,
          ].filter(Boolean).join(", ");
          return (
            <li className={c.source} key={r.oracle} data-status={r.status}>
              <span className={c.name}>
                {r.label}
                <a className="mono" href={ct(r.oracle)} target="_blank" rel="noreferrer">{short(r.oracle)}</a>
              </span>
              <span className={s.track} aria-hidden="true">
                <span className={s.scale}>
                  {median !== null && <span className={s.band} style={{ left: at(-limit), right: `calc(100% - ${at(limit)})` }} />}
                  {shift !== null && <span className={c.dot} style={{ left: at(shift) }} />}
                </span>
              </span>
              <span className={c.price}>{fmt(r.price)}</span>
              <span className={c.state}><strong>{STATUS_LABEL[r.status]}</strong>{NOTE[r.status] || detail}</span>
            </li>
          );
        })}
      </ul>
      <div className={`${s.verdict} ${ok ? s.accepted : s.refused}`} role="status">
        <strong>{ok ? fmt(median) : "Refused"}</strong>
        <span>
          {ok
            ? `Price accepted. ${freshCount} of ${readings.length} oracles are fresh and agree.`
            : status === "DIVERGENCE"
              ? "Oracles disagree. Callers receive DIVERGENCE and no price."
              : `${freshCount} of ${readings.length} oracles fresh, ${minSources} needed. Callers receive NOT_ENOUGH_FRESH_SOURCES and no price.`}
        </span>
      </div>
      <p className={s.simNote}>
        The green band is the range the guard accepts, {limit}% either side of the median. Readings beyond the scale sit
        at its edge. Default age limit: {Math.round(maxAgeSecs / 60)} minutes; a source can have its own.
      </p>
    </>
  );
}

export function Dashboard() {
  const [data, setData] = useState<CheckResponse | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [collateral, setCollateral] = useState(1000);
  const [log, setLog] = useState<LogLine[]>([]);

  const push = (l: Omit<LogLine, "at">) =>
    setLog((x) => [{ ...l, at: new Date().toLocaleTimeString() }, ...x].slice(0, 20));

  const refresh = useCallback(async () => {
    try {
      const r = await fetch("/api/stellar/check", { cache: "no-store" });
      setData(await r.json());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function scenario(name: (typeof SCENARIOS)[number][0], label: string) {
    setBusy(name);
    try {
      const r = await fetch("/api/stellar/scenario", { method: "POST", body: JSON.stringify({ scenario: name }) });
      const j = await r.json();
      if (!r.ok) push({ text: `${label} failed: ${j.error}`, tone: "bad" });
      else push({ text: `${label}: mock oracles set, based on ${fmt(j.base)} from ${j.baseSource}`, tone: "info", hashes: j.txs });
      await refresh();
    } catch {
      push({ text: `${label} failed: no answer from the server. Try again.`, tone: "bad" });
    } finally {
      setBusy(null);
    }
  }

  async function open() {
    setBusy("open");
    try {
      const r = await fetch("/api/stellar/open", { method: "POST", body: JSON.stringify({ collateral }) });
      const j = await r.json();
      if (j.ok) {
        push({
          text: `Position opened: ${collateral} ${d?.asset}, up to ${fmt(j.maxBorrow, 2)} USD to borrow at ${fmt(j.price)} from ${j.sourcesUsed} oracles`,
          tone: "ok",
          hashes: [{ label: "vault.open", hash: j.hash }],
        });
      } else {
        push({ text: `Vault refused: ${String(j.reason).replace(/^Blocked: /, "")}${j.errorCode ? ` (error #${j.errorCode})` : ""}`, tone: "bad" });
      }
    } catch {
      push({ text: "No answer from the server. Check your account in the explorer before you try again.", tone: "bad" });
    } finally {
      setBusy(null);
    }
  }

  const d = data?.deployment;
  const rep = data?.report;

  return (
    <>
      <section className={s.intro}>
        <h1>Break an oracle. Watch the vault refuse.</h1>
        <p>Everything here reads and writes real contracts on Stellar testnet. The page updates every 15 seconds.</p>
      </section>

      {!data && !offline && <p className={c.message}>Reading the testnet contract…</p>}
      {offline && <p className={`${c.message} ${c.error}`} role="alert">The server does not answer. Trying again every 15 seconds.</p>}
      {data?.error && <p className={`${c.message} ${c.error}`} role="alert">Stellar could not be read: {data.error}</p>}
      {data && !data.deployed && (
        <p className={c.message}>Contracts are not deployed yet. Run <code>npm run deploy</code>, then reload this page.</p>
      )}

      {data?.live && (
        <section className={`${s.sim} ${c.panel}`} aria-labelledby="live-title">
          <div className={s.simHead}>
            <div>
              <h2 id="live-title">Live feed</h2>
              <p className={c.sub}><code>{data.live.feed}</code> uses real oracles only.</p>
            </div>
          </div>
          <FeedReport report={data.live} />
        </section>
      )}

      {rep && (
        <section className={`${s.sim} ${c.panel}`} aria-labelledby="sandbox-title">
          <div className={s.simHead}>
            <div>
              <h2 id="sandbox-title">Sandbox</h2>
              <p className={c.sub}><code>{rep.feed}</code> adds two mock oracles that you can move.</p>
            </div>
            <div className={s.presets}>
              {SCENARIOS.map(([name, label]) => (
                <button key={name} type="button" disabled={!!busy} onClick={() => scenario(name, label)}>
                  {busy === name ? "Sending…" : label}
                </button>
              ))}
            </div>
          </div>
          <FeedReport report={rep} />
        </section>
      )}
      {rep && !data?.live && (
        <p className={c.message}>The live feed, with real oracles only, is not set up on this deployment yet.</p>
      )}

      {d && (
        <section className={c.columns}>
          <div>
            <h2>Open a vault position</h2>
            <p>
              The demo vault asks the guard for <code>{d.feed}</code> first and lends up to {d.ltvBps / 100}% of the
              collateral. If the price is refused, nothing is written.
            </p>
            <form className={c.form} onSubmit={(e) => { e.preventDefault(); open(); }}>
              <label htmlFor="collateral">Collateral in {d.asset}</label>
              <input id="collateral" type="number" min={1} step="any" required value={collateral || ""} onChange={(e) => setCollateral(Number(e.target.value))} />
              <button className={s.primary} disabled={!!busy}>{busy === "open" ? "Submitting…" : "Open position"}</button>
            </form>
          </div>
          <div>
            <h2>Activity</h2>
            {log.length === 0 && <p>Move an oracle or open a position. Each transaction appears here with a link to the explorer.</p>}
            <ul className={c.log} aria-live="polite">
              {log.map((l, i) => (
                <li key={log.length - i} data-tone={l.tone}>
                  <time>{l.at}</time>
                  <span>
                    {l.text}
                    {l.hashes?.map((h) => (
                      <a key={h.hash} href={tx(h.hash)} target="_blank" rel="noreferrer">{h.label} {short(h.hash)}</a>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {d && (
        <section className={c.contracts}>
          <h2>Check it yourself</h2>
          <dl>
            <div><dt>Guard contract</dt><dd><a className="mono" href={ct(d.guard)} target="_blank" rel="noreferrer">{d.guard}</a></dd></div>
            <div><dt>Vault contract</dt><dd><a className="mono" href={ct(d.vault)} target="_blank" rel="noreferrer">{d.vault}</a></dd></div>
            <div><dt>This report as JSON</dt><dd><a className="mono" href="/api/stellar/check">GET /api/stellar/check</a></dd></div>
          </dl>
        </section>
      )}
    </>
  );
}
