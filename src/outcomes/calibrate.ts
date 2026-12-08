import { loadConfig } from '../config.ts';
import { Store } from '../db/index.ts';
import { RUG_DROP_PCT } from './label.ts';

/**
 * Reads the backtest numbers out of the database. Read-only on purpose: it
 * takes no reading, writes no label and changes no weight, so running it
 * twice cannot move the thing it is measuring.
 *
 * The positive class is reported two ways. `rug` alone is what we actually
 * watched happen; `rug+gone` adds the tokens the source stopped returning,
 * which almost certainly failed but were never seen to fall. The headline
 * number uses rug+gone and says so, per docs/BACKTEST.md.
 */

export type Positive = 'rug' | 'rug+gone';

export interface LabelCounts {
  rug: number;
  gone: number;
  survived: number;
  pending: number;
}

export interface RuleRow {
  ruleId: string;
  /** labelled pools where this rule actually ran at the first assessment */
  evaluated: number;
  fired: number;
  tp: number;
  fp: number;
  fn: number;
  precisionPct: number | null;
  recallPct: number | null;
  /** positive rate among pools where it fired, over the base rate */
  lift: number | null;
}

export interface ThresholdRow {
  threshold: number;
  flagged: number;
  tp: number;
  fp: number;
  precisionPct: number | null;
  recallPct: number | null;
}

export interface Calibration {
  asOf: string;
  poolsTracked: number;
  observationsByCheckpoint: Record<string, number>;
  labels: LabelCounts;
  /** labelled pools that also carry a first assessment, i.e. the scorable sample */
  sample: number;
  backfilledBaselines: number;
  positive: Positive;
  basePositives: number;
  baseRatePct: number | null;
  rules: RuleRow[];
  thresholds: ThresholdRow[];
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null;
  return Math.round((1000 * numerator) / denominator) / 10;
}

/**
 * The scorable sample: every labelled pool, paired with its FIRST assessment.
 * Using the first is the whole point — scoring against a later one would let
 * the outcome leak into the prediction being graded.
 */
const SAMPLE_CTE = `
  WITH labelled AS (
    SELECT p.pool_address,
           o.label,
           (SELECT id FROM assessments
             WHERE pool_address = p.pool_address
             ORDER BY assessed_at ASC LIMIT 1) AS first_assessment
      FROM outcomes o
      JOIN pools p USING (pool_address)
     WHERE o.label = ANY($1::text[])
  )
  SELECT * FROM labelled WHERE first_assessment IS NOT NULL
`;

export async function calibrate(opts: { positive?: Positive; includeBackfilled?: boolean } = {}): Promise<Calibration> {
  const cfg = loadConfig();
  if (!cfg.databaseUrl) throw new Error('calibrate needs DATABASE_URL');
  const positive = opts.positive ?? 'rug+gone';
  const includeBackfilled = opts.includeBackfilled ?? true;
  const positiveLabels = positive === 'rug' ? ['rug'] : ['rug', 'gone'];
  const allLabels = ['rug', 'gone', 'survived'];

  const store = new Store(cfg.databaseUrl);
  const q = store.pool.query.bind(store.pool);

  // A backfilled t0 carries liquidity but no price, so it can only ever trigger
  // the liquidity half of the rug test. Excluding it answers "what do the
  // readings we took ourselves say", which is the stricter question.
  const baselineFilter = includeBackfilled
    ? ''
    : ` AND EXISTS (SELECT 1 FROM observations ob
                     WHERE ob.pool_address = l.pool_address
                       AND ob.checkpoint = 't0'
                       AND ob.source NOT LIKE 'backfilled%')`;

  try {
    const [{ rows: poolRows }, { rows: obsRows }, { rows: labelRows }, { rows: backfillRows }] = await Promise.all([
      q<{ n: string }>('SELECT count(*)::text AS n FROM pools'),
      q<{ checkpoint: string; n: string }>(
        'SELECT checkpoint, count(*)::text AS n FROM observations GROUP BY checkpoint',
      ),
      q<{ label: string; n: string }>('SELECT label, count(*)::text AS n FROM outcomes GROUP BY label'),
      q<{ n: string }>(
        "SELECT count(*)::text AS n FROM observations WHERE checkpoint = 't0' AND source LIKE 'backfilled%'",
      ),
    ]);

    const labels: LabelCounts = { rug: 0, gone: 0, survived: 0, pending: 0 };
    for (const r of labelRows) {
      if (r.label in labels) labels[r.label as keyof LabelCounts] = Number(r.n);
    }
    const observationsByCheckpoint: Record<string, number> = {};
    for (const r of obsRows) observationsByCheckpoint[r.checkpoint] = Number(r.n);

    const { rows: sampleRows } = await q<{ n: string; positives: string }>(
      `${SAMPLE_CTE.replace('SELECT * FROM labelled WHERE first_assessment IS NOT NULL', `
         SELECT count(*)::text AS n,
                count(*) FILTER (WHERE l.label = ANY($2::text[]))::text AS positives
           FROM labelled l
          WHERE l.first_assessment IS NOT NULL${baselineFilter}`)}`,
      [allLabels, positiveLabels],
    );
    const sample = Number(sampleRows[0]?.n ?? 0);
    const basePositives = Number(sampleRows[0]?.positives ?? 0);
    const baseRate = pct(basePositives, sample);

    // Only `evaluated` findings count. A rule that could not run is not a rule
    // that said "no", and scoring it as a negative would reward missing data.
    const { rows: ruleRows } = await q<{
      rule_id: string; evaluated: string; fired: string; tp: string; fp: string; fn: string;
    }>(
      `${SAMPLE_CTE.replace('SELECT * FROM labelled WHERE first_assessment IS NOT NULL', `
         SELECT f.rule_id,
                count(*)::text                                                            AS evaluated,
                count(*) FILTER (WHERE f.triggered)::text                                 AS fired,
                count(*) FILTER (WHERE f.triggered AND l.label = ANY($2::text[]))::text   AS tp,
                count(*) FILTER (WHERE f.triggered AND l.label = 'survived')::text        AS fp,
                count(*) FILTER (WHERE NOT f.triggered AND l.label = ANY($2::text[]))::text AS fn
           FROM labelled l
           JOIN findings f ON f.assessment_id = l.first_assessment
          WHERE l.first_assessment IS NOT NULL AND f.evaluated${baselineFilter}
          GROUP BY f.rule_id`)}`,
      [allLabels, positiveLabels],
    );

    const rules: RuleRow[] = ruleRows
      .map((r) => {
        const evaluated = Number(r.evaluated);
        const fired = Number(r.fired);
        const tp = Number(r.tp);
        const fp = Number(r.fp);
        const fn = Number(r.fn);
        const precisionPct = pct(tp, fired);
        // Lift is the honest measure of a rule's worth here: a rule that fires
        // on nearly everything can look precise simply because the base rate is
        // high, and its lift will sit at 1 to say so.
        const lift = precisionPct !== null && baseRate !== null && baseRate > 0
          ? Math.round((precisionPct / baseRate) * 100) / 100
          : null;
        return { ruleId: r.rule_id, evaluated, fired, tp, fp, fn, precisionPct, recallPct: pct(tp, tp + fn), lift };
      })
      .sort((a, b) => (b.lift ?? -1) - (a.lift ?? -1));

    const { rows: thresholdRows } = await q<{
      threshold: string; flagged: string; tp: string; fp: string; positives: string;
    }>(
      `${SAMPLE_CTE.replace('SELECT * FROM labelled WHERE first_assessment IS NOT NULL', `
         SELECT t.threshold::text AS threshold,
                count(*) FILTER (WHERE a.score >= t.threshold)::text                                  AS flagged,
                count(*) FILTER (WHERE a.score >= t.threshold AND l.label = ANY($2::text[]))::text    AS tp,
                count(*) FILTER (WHERE a.score >= t.threshold AND l.label = 'survived')::text         AS fp,
                count(*) FILTER (WHERE l.label = ANY($2::text[]))::text                               AS positives
           FROM labelled l
           JOIN assessments a ON a.id = l.first_assessment
          CROSS JOIN generate_series(0, 100, 5) AS t(threshold)
          WHERE l.first_assessment IS NOT NULL${baselineFilter}
          GROUP BY t.threshold
          ORDER BY t.threshold`)}`,
      [allLabels, positiveLabels],
    );

    const thresholds: ThresholdRow[] = thresholdRows.map((r) => {
      const flagged = Number(r.flagged);
      const tp = Number(r.tp);
      return {
        threshold: Number(r.threshold),
        flagged,
        tp,
        fp: Number(r.fp),
        precisionPct: pct(tp, flagged),
        recallPct: pct(tp, Number(r.positives)),
      };
    });

    return {
      asOf: new Date().toISOString(),
      poolsTracked: Number(poolRows[0]?.n ?? 0),
      observationsByCheckpoint,
      labels,
      sample,
      backfilledBaselines: Number(backfillRows[0]?.n ?? 0),
      positive,
      basePositives,
      baseRatePct: baseRate,
      rules,
      thresholds,
    };
  } finally {
    await store.close();
  }
}

function pad(s: string | number | null, width: number, right = true): string {
  const v = s === null ? '—' : String(s);
  return right ? v.padStart(width) : v.padEnd(width);
}

export function render(c: Calibration): string {
  const out: string[] = [];
  const total = c.labels.rug + c.labels.gone + c.labels.survived + c.labels.pending;
  const settled = c.labels.rug + c.labels.gone + c.labels.survived;

  out.push(`as of ${c.asOf}`);
  out.push(`pools tracked: ${c.poolsTracked}`);
  out.push(
    `observations: ${['t0', 't1h', 't6h', 't24h']
      .map((k) => `${k}=${c.observationsByCheckpoint[k] ?? 0}`)
      .join(' ')}`,
  );
  out.push('');
  out.push(`labels (n=${total}):`);
  for (const k of ['rug', 'gone', 'survived', 'pending'] as const) {
    const n = c.labels[k];
    out.push(`  ${pad(k, 9, false)} ${pad(n, 6)}  ${pad(pct(n, total), 5)}%`);
  }
  out.push(`  settled (rug+gone+survived): ${settled}, of which ${c.backfilledBaselines} t0 rows were backfilled`);
  out.push('');
  out.push(
    `scorable sample n=${c.sample} (labelled pools with a first assessment), positive class "${c.positive}", ` +
      `base rate ${c.baseRatePct ?? '—'}% (${c.basePositives}/${c.sample}), rug threshold ${RUG_DROP_PCT}%`,
  );
  out.push('');
  out.push('per rule, scored on the FIRST assessment, evaluated rows only:');
  out.push(`  ${pad('rule', 24, false)} ${pad('n', 5)} ${pad('fired', 6)} ${pad('tp', 5)} ${pad('fp', 5)} ${pad('fn', 5)} ${pad('prec%', 7)} ${pad('rec%', 7)} ${pad('lift', 6)}`);
  for (const r of c.rules) {
    out.push(
      `  ${pad(r.ruleId, 24, false)} ${pad(r.evaluated, 5)} ${pad(r.fired, 6)} ${pad(r.tp, 5)} ${pad(r.fp, 5)} ` +
        `${pad(r.fn, 5)} ${pad(r.precisionPct, 7)} ${pad(r.recallPct, 7)} ${pad(r.lift, 6)}`,
    );
  }
  out.push('');
  out.push('score threshold sweep:');
  out.push(`  ${pad('>=', 4)} ${pad('flagged', 8)} ${pad('tp', 5)} ${pad('fp', 5)} ${pad('prec%', 7)} ${pad('rec%', 7)}`);
  for (const t of c.thresholds) {
    if (t.flagged === 0 && t.threshold > 0) continue;
    out.push(`  ${pad(t.threshold, 4)} ${pad(t.flagged, 8)} ${pad(t.tp, 5)} ${pad(t.fp, 5)} ${pad(t.precisionPct, 7)} ${pad(t.recallPct, 7)}`);
  }
  return out.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const positive: Positive = process.argv.includes('--rug-only') ? 'rug' : 'rug+gone';
  const includeBackfilled = !process.argv.includes('--no-backfilled');
  const c = await calibrate({ positive, includeBackfilled });
  console.log(render(c));
  if (!includeBackfilled) console.log('\n(backfilled t0 baselines excluded)');
}
