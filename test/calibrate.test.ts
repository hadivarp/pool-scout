import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render, type Calibration } from '../src/outcomes/calibrate.ts';

const base: Calibration = {
  asOf: '2026-12-08T06:00:00.000Z',
  poolsTracked: 300,
  observationsByCheckpoint: { t0: 300, t1h: 280, t6h: 240, t24h: 120 },
  labels: { rug: 30, gone: 20, survived: 70, pending: 180 },
  sample: 120,
  backfilledBaselines: 174,
  positive: 'rug+gone',
  basePositives: 50,
  baseRatePct: 41.7,
  rules: [
    { ruleId: 'serial_deployer', evaluated: 120, fired: 40, tp: 30, fp: 10, fn: 20, precisionPct: 75, recallPct: 60, lift: 1.8 },
    { ruleId: 'thin_liquidity', evaluated: 118, fired: 110, tp: 46, fp: 64, fn: 4, precisionPct: 41.8, recallPct: 92, lift: 1 },
    { ruleId: 'mint_authority_live', evaluated: 120, fired: 0, tp: 0, fp: 0, fn: 50, precisionPct: null, recallPct: 0, lift: null },
  ],
  thresholds: [
    { threshold: 0, flagged: 120, tp: 50, fp: 70, precisionPct: 41.7, recallPct: 100 },
    { threshold: 35, flagged: 40, tp: 28, fp: 12, precisionPct: 70, recallPct: 56 },
    { threshold: 95, flagged: 0, tp: 0, fp: 0, precisionPct: null, recallPct: null },
  ],
};

test('every reported number carries its n', () => {
  const out = render(base);
  assert.match(out, /labels \(n=300\)/);
  assert.match(out, /scorable sample n=120/);
  assert.match(out, /base rate 41\.7% \(50\/120\)/);
});

test('a rule that could not produce a precision prints a dash, not a zero', () => {
  const out = render(base);
  const line = out.split('\n').find((l) => l.includes('mint_authority_live'));
  assert.ok(line !== undefined);
  // 0% precision would claim the rule fired and was wrong; it never fired.
  assert.match(line, /—/);
  assert.doesNotMatch(line, /\b0\.0\b/);
});

test('the backfilled baseline count is reported, not silently folded in', () => {
  assert.match(render(base), /174 t0 rows were backfilled/);
});

test('empty thresholds above the last flagged score are dropped, zero is kept', () => {
  const out = render(base);
  assert.match(out, /^\s+0\s+120\s/m);
  assert.doesNotMatch(out, /^\s+95\s/m);
});
