import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backtestTable, MIN_BACKTEST_SAMPLE } from '../src/web/snapshot.ts';
import type { Calibration } from '../src/outcomes/calibrate.ts';

const calibration = (over: Partial<Calibration> = {}): Calibration => ({
  asOf: '2026-12-08T16:00:00.000Z',
  poolsTracked: 6000,
  observationsByCheckpoint: { t0: 6000, t1h: 5800, t6h: 5000, t24h: 1000 },
  labels: { rug: 190, gone: 10, survived: 800, pending: 5000 },
  sample: 1000,
  backfilledBaselines: 174,
  positive: 'rug+gone',
  basePositives: 200,
  baseRatePct: 20,
  rules: [
    { ruleId: 'serial_deployer', evaluated: 990, fired: 670, tp: 170, fp: 500, fn: 30, precisionPct: 25.4, recallPct: 85, lift: 1.27 },
    { ruleId: 'mint_authority_live', evaluated: 1000, fired: 0, tp: 0, fp: 0, fn: 200, precisionPct: null, recallPct: 0, lift: null },
  ],
  thresholds: [],
  ...over,
});

test('a sample with no negatives is not published, however large', () => {
  // Every precision is 100% by construction when nothing survived; publishing
  // it would publish an artifact.
  assert.equal(backtestTable(calibration({ sample: 479, basePositives: 479 })), null);
});

test('a sample with no positives is not published either', () => {
  assert.equal(backtestTable(calibration({ sample: 500, basePositives: 0 })), null);
});

test('a sample below the floor is not published', () => {
  assert.equal(backtestTable(calibration({ sample: MIN_BACKTEST_SAMPLE - 1, basePositives: 40 })), null);
});

test('a usable sample renders with n and base rate stated', () => {
  const t = backtestTable(calibration());
  assert.ok(t !== null);
  assert.match(t.note, /n=1000/);
  assert.match(t.note, /base rate 20% \(200\/1000\)/);
  assert.deepEqual(t.headers, ['rule', 'n', 'fired', 'precision %', 'recall %', 'lift']);
  assert.deepEqual(t.rows[0], ['serial_deployer', '990', '670', '25.4', '85', '1.27']);
});

test('a rule that never fired shows a dash, not a zero precision', () => {
  const t = backtestTable(calibration());
  assert.deepEqual(t?.rows[1], ['mint_authority_live', '1000', '0', '—', '0', '—']);
});
