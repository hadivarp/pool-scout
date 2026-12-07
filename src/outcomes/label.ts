/** Checkpoints, as offsets from when the pool was first seen. */
export const CHECKPOINTS = [
  { name: 't1h', afterMinutes: 60 },
  { name: 't6h', afterMinutes: 360 },
  { name: 't24h', afterMinutes: 1440 },
] as const;

export type CheckpointName = (typeof CHECKPOINTS)[number]['name'];
export type Label = 'rug' | 'gone' | 'survived' | 'pending';

/** A drop of this much from the t0 reading, at any checkpoint, is a rug. */
export const RUG_DROP_PCT = 90;

export interface Reading {
  checkpoint: 't0' | CheckpointName;
  found: boolean;
  liquidityUsd: number | null;
  priceUsd: number | null;
}

export interface Verdict {
  label: Label;
  reason: string;
  decidedAtCheckpoint: string | null;
  baselineLiquidityUsd: number | null;
  baselinePriceUsd: number | null;
  worstLiquidityDropPct: number | null;
  worstPriceDropPct: number | null;
}

function dropPct(baseline: number | null, now: number | null): number | null {
  if (baseline === null || now === null || baseline <= 0) return null;
  return ((baseline - now) / baseline) * 100;
}

const ORDER: Record<string, number> = { t0: 0, t1h: 1, t6h: 2, t24h: 3 };

/**
 * Labels a pool from its readings.
 *
 * `gone` is kept separate from `rug` on purpose. A token the source stops
 * returning has almost certainly failed, but "we can no longer see it" is a
 * different claim from "we watched its liquidity fall 90%", and folding the
 * two together would quietly inflate the rug rate the backtest reports. The
 * analysis can merge them; the labeller should not decide that.
 */
export function label(readings: Reading[]): Verdict {
  const t0 = readings.find((r) => r.checkpoint === 't0');
  const later = readings
    .filter((r) => r.checkpoint !== 't0')
    .sort((a, b) => (ORDER[a.checkpoint] ?? 0) - (ORDER[b.checkpoint] ?? 0));
  const base = {
    baselineLiquidityUsd: t0?.liquidityUsd ?? null,
    baselinePriceUsd: t0?.priceUsd ?? null,
  };

  if (t0 === undefined) {
    return { label: 'pending', reason: 'no baseline reading', decidedAtCheckpoint: null, ...base, worstLiquidityDropPct: null, worstPriceDropPct: null };
  }

  let worstLiq: number | null = null;
  let worstPrice: number | null = null;
  for (const r of later) {
    const dl = dropPct(t0.liquidityUsd, r.liquidityUsd);
    const dp = dropPct(t0.priceUsd, r.priceUsd);
    if (dl !== null && (worstLiq === null || dl > worstLiq)) worstLiq = dl;
    if (dp !== null && (worstPrice === null || dp > worstPrice)) worstPrice = dp;
  }
  const worst = { worstLiquidityDropPct: worstLiq, worstPriceDropPct: worstPrice };

  // Earliest checkpoint that crosses the threshold wins, so the label records
  // when it happened rather than only that it did.
  for (const r of later) {
    const dl = dropPct(t0.liquidityUsd, r.liquidityUsd);
    const dp = dropPct(t0.priceUsd, r.priceUsd);
    if (dl !== null && dl > RUG_DROP_PCT) {
      return { label: 'rug', reason: `liquidity fell ${dl.toFixed(1)}% from $${(t0.liquidityUsd ?? 0).toFixed(2)} by ${r.checkpoint}`, decidedAtCheckpoint: r.checkpoint, ...base, ...worst };
    }
    if (dp !== null && dp > RUG_DROP_PCT) {
      return { label: 'rug', reason: `price fell ${dp.toFixed(1)}% by ${r.checkpoint}`, decidedAtCheckpoint: r.checkpoint, ...base, ...worst };
    }
  }

  const missing = later.find((r) => !r.found);
  if (missing !== undefined) {
    return { label: 'gone', reason: `token no longer returned by the data source at ${missing.checkpoint}`, decidedAtCheckpoint: missing.checkpoint, ...base, ...worst };
  }

  if (later.some((r) => r.checkpoint === 't24h')) {
    return { label: 'survived', reason: `still listed at t24h with no drop over ${RUG_DROP_PCT}%`, decidedAtCheckpoint: 't24h', ...base, ...worst };
  }

  return { label: 'pending', reason: `${later.length} of ${CHECKPOINTS.length} checkpoints taken`, decidedAtCheckpoint: null, ...base, ...worst };
}
