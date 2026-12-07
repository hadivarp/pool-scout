import { loadConfig } from '../config.ts';
import pg from 'pg';

/**
 * Pools discovered before outcome tracking existed have no t0 row, so they
 * could never be labelled. Their liquidity at scan time was however already
 * stored, as the evidence behind the thin_liquidity finding, together with the
 * timestamp of the fetch that produced it.
 *
 * That is a real reading, not a reconstruction, so it is a legitimate
 * baseline. Price was not captured then and stays null: these rows can carry
 * the liquidity half of the rug test and nothing more. The source column says
 * so, so the backtest can exclude them if it wants a uniform sample.
 */
export async function backfillBaselines(databaseUrl: string): Promise<number> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    const { rowCount } = await pool.query(`
      INSERT INTO observations (pool_address, base_mint, checkpoint, due_at, observed_at, found, liquidity_usd, price_usd, holder_count, source)
      SELECT DISTINCT ON (p.pool_address)
             p.pool_address,
             p.base_mint,
             't0',
             p.first_seen,
             (e->>'fetchedAt')::timestamptz,
             TRUE,
             (e->>'value')::double precision,
             NULL,
             NULL,
             'backfilled from findings evidence: ' || (e->>'source')
        FROM pools p
        JOIN assessments a ON a.pool_address = p.pool_address
        JOIN findings f    ON f.assessment_id = a.id AND f.rule_id = 'thin_liquidity'
        CROSS JOIN LATERAL jsonb_array_elements(f.evidence) AS e
       WHERE f.evaluated
         AND e->>'value' ~ '^[0-9.]+$'
         AND NOT EXISTS (SELECT 1 FROM observations o WHERE o.pool_address = p.pool_address AND o.checkpoint = 't0')
       ORDER BY p.pool_address, a.assessed_at ASC
      ON CONFLICT (pool_address, checkpoint) DO NOTHING
    `);
    return rowCount ?? 0;
  } finally {
    await pool.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = await backfillBaselines(loadConfig().databaseUrl);
  console.log(`backfilled ${n} t0 baselines from stored findings evidence`);
}
