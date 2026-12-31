import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

/** Builders for the exact XDR shapes the contracts expect (struct = map with sorted symbol keys). */

export const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export const u32 = (n: number) => xdr.ScVal.scvU32(n);
export const u64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
export const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });
export const addr = (id: string) => new Address(id).toScVal();
/** BytesN<32> from 64 hex chars (no 0x). */
export function bytes32(hex: string): xdr.ScVal {
  const h = hex.replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error(`data_id must be 32 bytes of hex, got "${hex}"`);
  return xdr.ScVal.scvBytes(Buffer.from(h, "hex"));
}

/** SEP-40 `Asset::Other(Symbol)` */
export const assetOther = (code: string) => xdr.ScVal.scvVec([sym("Other"), sym(code)]);

export function struct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const keys = Object.keys(fields).sort();
  return xdr.ScVal.scvMap(keys.map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k] })));
}

export interface SourceInput {
  oracle: string;
  asset: string;
  /** per-source staleness limit; 0/undefined = feed default */
  maxAgeSecs?: number;
}

export function feedConfig(c: {
  sources: SourceInput[];
  maxAgeSecs: number;
  maxDeviationBps: number;
  minSources: number;
}): xdr.ScVal {
  return struct({
    sources: xdr.ScVal.scvVec(
      c.sources.map((s) => struct({ oracle: addr(s.oracle), asset: assetOther(s.asset), max_age_secs: u64(s.maxAgeSecs ?? 0) })),
    ),
    max_age_secs: u64(c.maxAgeSecs),
    max_deviation_bps: u32(c.maxDeviationBps),
    min_sources: u32(c.minSources),
  });
}
