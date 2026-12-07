import { test } from 'node:test';
import assert from 'node:assert/strict';
import { label, RUG_DROP_PCT, type Reading } from '../src/outcomes/label.ts';

const t0 = (liq: number, price: number): Reading => ({ checkpoint: 't0', found: true, liquidityUsd: liq, priceUsd: price });
const at = (cp: 't1h' | 't6h' | 't24h', liq: number | null, price: number | null, found = true): Reading =>
  ({ checkpoint: cp, found, liquidityUsd: liq, priceUsd: price });

test('liquidity drained past the threshold is a rug, dated to the checkpoint', () => {
  const v = label([t0(10_000, 1), at('t1h', 9_000, 0.9), at('t6h', 400, 0.05)]);
  assert.equal(v.label, 'rug');
  assert.equal(v.decidedAtCheckpoint, 't6h');
  assert.match(v.reason, /liquidity fell 96\.0%/);
});

test('a price collapse alone is a rug even if liquidity holds', () => {
  const v = label([t0(10_000, 1), at('t1h', 9_800, 0.02)]);
  assert.equal(v.label, 'rug');
  assert.match(v.reason, /price fell 98\.0%/);
});

test('a drop just short of the threshold is not a rug', () => {
  const v = label([t0(10_000, 1), at('t1h', 1_001, 0.11), at('t6h', 1_001, 0.11), at('t24h', 1_001, 0.11)]);
  assert.equal(v.label, 'survived');
  assert.ok((v.worstLiquidityDropPct ?? 0) < RUG_DROP_PCT);
});

test('disappearing is labelled gone, kept distinct from rug', () => {
  const v = label([t0(10_000, 1), at('t1h', 9_000, 0.9), at('t6h', null, null, false)]);
  assert.equal(v.label, 'gone');
  assert.equal(v.decidedAtCheckpoint, 't6h');
});

test('a measured rug outranks a later disappearance', () => {
  const v = label([t0(10_000, 1), at('t1h', 100, 0.01), at('t6h', null, null, false)]);
  assert.equal(v.label, 'rug', 'the earlier measured collapse is the better evidence');
});

test('pending until the final checkpoint lands', () => {
  const v = label([t0(10_000, 1), at('t1h', 9_000, 0.9)]);
  assert.equal(v.label, 'pending');
  assert.match(v.reason, /1 of 3 checkpoints/);
});

test('no baseline means no verdict', () => {
  assert.equal(label([at('t24h', 1, 1)]).label, 'pending');
});

test('a zero baseline cannot produce a percentage drop', () => {
  const v = label([t0(0, 0), at('t24h', 0, 0)]);
  assert.equal(v.label, 'survived');
  assert.equal(v.worstLiquidityDropPct, null);
});

test('worst drop is tracked even when the pool survives', () => {
  const v = label([t0(1_000, 1), at('t1h', 300, 0.3), at('t6h', 900, 0.9), at('t24h', 950, 0.95)]);
  assert.equal(v.label, 'survived');
  assert.equal(Math.round(v.worstLiquidityDropPct ?? 0), 70);
});
