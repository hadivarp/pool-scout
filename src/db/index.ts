import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Assessment } from '../rules/engine.ts';
import type { PoolSnapshot } from '../rules/types.ts';

export class Store {
  readonly pool: pg.Pool;
  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({ connectionString: databaseUrl });
  }

  async migrate(): Promise<void> {
    const sql = await readFile(fileURLToPath(new URL('./schema.sql', import.meta.url)), 'utf8');
    await this.pool.query(sql);
  }

  async upsertPool(p: PoolSnapshot): Promise<void> {
    await this.pool.query(
      `INSERT INTO pools (pool_address, name, dex, base_mint, quote_mint, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (pool_address) DO UPDATE SET name = EXCLUDED.name`,
      [p.poolAddress, p.name, p.dex, p.baseMint, p.quoteMint, p.createdAt || null],
    );
  }

  /**
   * The provider's feed returns the same pools for as long as they stay
   * recent, so a 5-minute scan re-assesses each one roughly 288 times a day.
   * Storing every repeat would be tens of MB a day of identical rows on a
   * small disk, and would skew any later analysis toward whichever pools
   * lingered longest in the feed. Only a changed result is a new row.
   */
  async saveIfChanged(a: Assessment): Promise<boolean> {
    const { rows } = await this.pool.query<{ score: number; verdict: string; coverage: number }>(
      `SELECT score, verdict, coverage FROM assessments
        WHERE pool_address = $1 ORDER BY assessed_at DESC LIMIT 1`,
      [a.poolAddress],
    );
    const last = rows[0];
    if (last !== undefined && last.score === a.score && last.verdict === a.verdict && Math.abs(last.coverage - a.coverage) < 0.001) {
      return false;
    }
    await this.saveAssessment(a);
    return true;
  }

  async saveAssessment(a: Assessment): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO assessments (pool_address, score, verdict, coverage, assessed_at)
         VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (pool_address, assessed_at) DO NOTHING
         RETURNING id`,
        [a.poolAddress, a.score, a.verdict, a.coverage, a.assessedAt],
      );
      const id = rows[0]?.id;
      if (id !== undefined) {
        for (const f of a.findings) {
          await client.query(
            `INSERT INTO findings (assessment_id, rule_id, evaluated, triggered, score, severity, test, explanation, evidence)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [id, f.ruleId, f.evaluated, f.triggered, f.score, f.severity, f.test, f.explanation, JSON.stringify(f.evidence)],
          );
        }
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  /** Pools never briefed before, worst first. */
  async unbriefed(limit: number): Promise<Assessment[]> {
    const { rows } = await this.pool.query(
      `SELECT a.pool_address, p.name, a.score, a.verdict, a.coverage, a.assessed_at
         FROM assessments a JOIN pools p USING (pool_address)
        WHERE a.assessed_at > now() - interval '24 hours'
        ORDER BY a.score DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({
      poolAddress: r.pool_address, name: r.name, score: r.score, verdict: r.verdict,
      coverage: r.coverage, findings: [], skipped: [], assessedAt: new Date(r.assessed_at).toISOString(),
    }));
  }

  /**
   * Evidence rows are the bulk of the data and the box is small, so old
   * assessments are dropped on a fixed window. Cheap enough to run on every
   * scan: the predicate is on an indexed column and usually matches nothing.
   */
  async prune(retentionDays: number): Promise<number> {
    const { rowCount } = await this.pool.query(
      `DELETE FROM assessments WHERE assessed_at < now() - ($1 || ' days')::interval`,
      [retentionDays],
    );
    return rowCount ?? 0;
  }

  async close(): Promise<void> { await this.pool.end(); }
}
