"use client";

import { useState } from "react";
import s from "../_site/site.module.css";

// Same rules as contracts/price-guard `evaluate()`, with example prices.
const BASE = 1.0677;
const RANGE = 5; // each slider moves a price by up to ±5%
const LIMIT = 2; // maximum deviation, percent
const MIN_SOURCES = 2;

interface Oracle { shift: number; stale: boolean }
const make = (shifts: number[], stale: boolean[] = []): Oracle[] =>
  shifts.map((shift, i) => ({ shift, stale: stale[i] ?? false }));

const PRESETS: [string, Oracle[]][] = [
  ["All agree", make([0, 0.2, -0.2])],
  ["One drifts away", make([0, 0.2, 4])],
  ["Two go stale", make([0, 0.2, -0.2], [false, true, true])],
];

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const v = [...xs].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const at = (pct: number) => `${((pct + RANGE) / (2 * RANGE)) * 100}%`;
const clamp = (x: number) => Math.max(-RANGE, Math.min(RANGE, x));

export function Simulator() {
  const [oracles, setOracles] = useState(PRESETS[1][1]);
  const set = (i: number, next: Partial<Oracle>) => setOracles((all) => all.map((o, j) => (j === i ? { ...o, ...next } : o)));

  const price = (o: Oracle) => BASE * (1 + o.shift / 100);
  const fresh = oracles.filter((o) => !o.stale);
  const mid = median(fresh.map(price));
  const far = (o: Oracle) => mid !== null && (Math.abs(price(o) - mid) / mid) * 100 > LIMIT;
  const enough = fresh.length >= MIN_SOURCES;
  const ok = enough && !fresh.some(far);

  // Edges of the accepted band, on the sliders' scale.
  const edge = (sign: number) => clamp((((mid ?? BASE) * (1 + (sign * LIMIT) / 100)) / BASE - 1) * 100);

  return (
    <section className={s.sim} aria-labelledby="sim-title">
      <div className={s.simHead}>
        <h2 id="sim-title">Move an oracle. See what the guard does.</h2>
        <div className={s.presets}>
          {PRESETS.map(([name, state]) => (
            <button key={name} type="button" aria-pressed={oracles === state} onClick={() => setOracles(state)}>{name}</button>
          ))}
        </div>
      </div>

      {oracles.map((o, i) => {
        const name = `Oracle ${"ABC"[i]}`;
        const status = o.stale ? "Stale" : far(o) ? "Outlier" : "OK";
        return (
          <div className={s.oracle} key={name} data-status={status}>
            <span className={s.name}>{name}</span>
            <span className={s.track}>
              <span className={s.scale} aria-hidden="true">
                {mid !== null && <span className={s.band} style={{ left: at(edge(-1)), right: `calc(100% - ${at(edge(1))})` }} />}
              </span>
              <input
                type="range" min={-RANGE} max={RANGE} step={0.1} value={o.shift}
                aria-label={`${name} price`} aria-valuetext={`${price(o).toFixed(4)}, ${status}`}
                onChange={(e) => set(i, { shift: Number(e.target.value) })}
              />
            </span>
            <span className={s.reading}>{price(o).toFixed(4)}</span>
            <span className={s.state}>{status}</span>
            <label className={s.stale}>
              <input type="checkbox" checked={o.stale} onChange={(e) => set(i, { stale: e.target.checked })} /> Stale
            </label>
          </div>
        );
      })}

      <div className={`${s.verdict} ${ok ? s.accepted : s.refused}`} role="status">
        <strong>{ok ? mid!.toFixed(4) : "Refused"}</strong>
        <span>
          {ok
            ? `Price accepted. ${fresh.length} fresh oracles are within ${LIMIT}% of the median.`
            : enough
              ? "Oracles disagree. You receive DIVERGENCE and no price."
              : `Only ${fresh.length} fresh, and ${MIN_SOURCES} are needed. You receive NOT_ENOUGH_FRESH_SOURCES and no price.`}
        </span>
      </div>
      <p className={s.simNote}>
        A simulation in your browser with example prices. The green band is the range the guard accepts, {LIMIT}% either side of the median.
      </p>
    </section>
  );
}
