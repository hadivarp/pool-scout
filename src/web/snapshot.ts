import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { loadConfig } from '../config.ts';
import { Store } from '../db/index.ts';
import { makeProvider } from '../providers/index.ts';
import { calibrate, type Calibration } from '../outcomes/calibrate.ts';
import { renderPage, type PageData } from './view.ts';

/**
 * Renders the read-only view to a file, for publishing as a static page.
 *
 * A snapshot rather than a running server: nothing has to listen, no port is
 * open, and the host serving the HTML never touches the database.
 */

/** Below this the per-rule cells are too small to publish a rate from. */
export const MIN_BACKTEST_SAMPLE = 200;

/**
 * A sample with no negatives in it cannot produce a precision — every rule
 * scores 100% by construction. Publishing that would be publishing an
 * artifact, so the section keeps saying "still collecting" until the
 * `survived` cohort exists.
 */
export function backtestTable(c: Calibration): PageData['backtest'] {
  const negatives = c.sample - c.basePositives;
  if (c.sample < MIN_BACKTEST_SAMPLE || negatives === 0 || c.basePositives === 0) return null;
  return {
    note: `n=${c.sample} labelled pools, scored on the first assessment. Positive class "${c.positive}", `
      + `base rate ${c.baseRatePct ?? '—'}% (${c.basePositives}/${c.sample}). `
      + `Lift is the rule's hit rate over that base rate: 1.0 means firing told you nothing.`,
    headers: ['rule', 'n', 'fired', 'precision %', 'recall %', 'lift'],
    rows: c.rules.map((r) => [
      r.ruleId,
      String(r.evaluated),
      String(r.fired),
      r.precisionPct === null ? '—' : String(r.precisionPct),
      r.recallPct === null ? '—' : String(r.recallPct),
      r.lift === null ? '—' : r.lift.toFixed(2),
    ]),
  };
}

export async function buildSnapshot(): Promise<string> {
  const cfg = loadConfig();
  if (!cfg.databaseUrl) throw new Error('the snapshot needs DATABASE_URL');
  const store = new Store(cfg.databaseUrl);
  const attribution = makeProvider(cfg).attribution;
  try {
    const [pools, briefs] = await Promise.all([store.recentScored(25), store.recentBriefs(5)]);
    // A failure here must not cost the whole page; the section simply stays
    // on its "still collecting" note.
    const backtest = await calibrate().then(backtestTable).catch(() => null);
    const data: PageData = { generatedAt: new Date().toISOString(), attribution, pools, briefs, backtest };
    return renderPage(data);
  } finally {
    await store.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = process.argv[2];
  if (out === undefined) throw new Error('usage: snapshot <output.html>');
  const html = await buildSnapshot();
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, html, 'utf8');
  console.log(`wrote ${out} (${html.length} bytes)`);
}
