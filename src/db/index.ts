import pg from 'pg';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Assessment } from '../rules/engine.ts';
import type { Reading, Verdict } from '../outcomes/label.ts';
import type { HolderFacts } from '../rules/types.ts';
import type { ScoredPool } from '../web/view.ts';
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

  // ---- brief delivery queue ---------------------------------------------

  async enqueueBrief(body: string, poolCount: number): Promise<string> {
    const { rows } = await this.pool.query<{ id: string }>(
      `INSERT INTO briefs (pool_count, body, status) VALUES ($1,$2,'pending') RETURNING id`,
      [poolCount, body],
    );
    return rows[0]!.id;
  }

  /**
   * Oldest first, and only those still worth trying. A brief that has failed
   * many times or is a day old is dropped rather than retried for ever: a
   * stale market brief has no value, and an unbounded queue would eventually
   * be its own problem on a small disk.
   */
  async pendingBriefs(maxAttempts: number, maxAgeHours: number): Promise<{ id: string; body: string; attempts: number }[]> {
    const { rows } = await this.pool.query(
      `SELECT id, body, attempts FROM briefs
        WHERE status = 'pending' AND attempts < $1
          AND created_at > now() - ($2 || ' hours')::interval
        ORDER BY created_at ASC LIMIT 20`,
      [maxAttempts, maxAgeHours],
    );
    return rows.map((r) => ({ id: r.id, body: r.body, attempts: r.attempts }));
  }

  async markBriefSent(id: string): Promise<void> {
    await this.pool.query(
      `UPDATE briefs SET status='sent', sent_at=now(), attempts=attempts+1, last_attempt_at=now(), last_error=NULL WHERE id=$1`,
      [id],
    );
  }

  async markBriefFailed(id: string, error: string): Promise<void> {
    await this.pool.query(
      `UPDATE briefs SET attempts=attempts+1, last_attempt_at=now(), last_error=$2 WHERE id=$1`,
      [id, error.slice(0, 500)],
    );
  }

  async expireStaleBriefs(maxAttempts: number, maxAgeHours: number): Promise<number> {
    const { rowCount } = await this.pool.query(
      `UPDATE briefs SET status='expired'
        WHERE status='pending' AND (attempts >= $1 OR created_at <= now() - ($2 || ' hours')::interval)`,
      [maxAttempts, maxAgeHours],
    );
    return rowCount ?? 0;
  }

  // ---- outcome tracking -------------------------------------------------

  /**
   * Baseline reading, written once when a pool is first seen.
   *
   * Guarded on first_seen so a pool that was already known before outcome
   * tracking existed cannot pick up a "baseline" taken hours after discovery.
   * A late baseline would silently understate every later drop measured
   * against it, which is worse than having no baseline at all.
   */
  async recordBaseline(poolAddress: string, baseMint: string, freshWithinMinutes: number, m: { found: boolean; liquidityUsd: number | null; priceUsd: number | null; holderCount: number | null; source: string }): Promise<void> {
    await this.pool.query(
      `INSERT INTO observations (pool_address, base_mint, checkpoint, due_at, found, liquidity_usd, price_usd, holder_count, source)
       SELECT p.pool_address, $2, 't0', p.first_seen, $4, $5, $6, $7, $8
         FROM pools p
        WHERE p.pool_address = $1
          AND p.first_seen > now() - ($3 || ' minutes')::interval
       ON CONFLICT (pool_address, checkpoint) DO NOTHING`,
      [poolAddress, baseMint, freshWithinMinutes, m.found, m.liquidityUsd, m.priceUsd, m.holderCount, m.source],
    );
  }

  /** Pools whose named checkpoint has fallen due and has not been taken. */
  async dueCheckpoints(checkpoint: string, afterMinutes: number, limit: number): Promise<{ poolAddress: string; baseMint: string; dueAt: Date }[]> {
    const { rows } = await this.pool.query(
      `SELECT p.pool_address, p.base_mint, p.first_seen + ($2 || ' minutes')::interval AS due_at
         FROM pools p
         JOIN observations b ON b.pool_address = p.pool_address AND b.checkpoint = 't0'
        WHERE p.first_seen + ($2 || ' minutes')::interval <= now()
          AND NOT EXISTS (
            SELECT 1 FROM observations o
             WHERE o.pool_address = p.pool_address AND o.checkpoint = $1
          )
        ORDER BY due_at ASC
        LIMIT $3`,
      [checkpoint, afterMinutes, limit],
    );
    return rows.map((r) => ({ poolAddress: r.pool_address, baseMint: r.base_mint, dueAt: new Date(r.due_at) }));
  }

  async recordObservation(poolAddress: string, baseMint: string, checkpoint: string, dueAt: Date, m: { found: boolean; liquidityUsd: number | null; priceUsd: number | null; holderCount: number | null; source: string }): Promise<void> {
    await this.pool.query(
      `INSERT INTO observations (pool_address, base_mint, checkpoint, due_at, found, liquidity_usd, price_usd, holder_count, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (pool_address, checkpoint) DO NOTHING`,
      [poolAddress, baseMint, checkpoint, dueAt, m.found, m.liquidityUsd, m.priceUsd, m.holderCount, m.source],
    );
  }

  async readingsFor(poolAddress: string): Promise<Reading[]> {
    const { rows } = await this.pool.query(
      `SELECT checkpoint, found, liquidity_usd, price_usd FROM observations
        WHERE pool_address = $1`,
      [poolAddress],
    );
    return rows.map((r) => ({
      checkpoint: r.checkpoint,
      found: r.found,
      liquidityUsd: r.liquidity_usd === null ? null : Number(r.liquidity_usd),
      priceUsd: r.price_usd === null ? null : Number(r.price_usd),
    }));
  }

  /** Pools with a baseline whose label is still open. */
  /** A cached holder reading, or null when there is none fresh enough to use. */
  async cachedHolders(mint: string, ttlMinutes: number): Promise<HolderFacts | null> {
    const { rows } = await this.pool.query(
      `SELECT mint, top_holder_pct, top10_pct, program_owned_pct, holder_count, source, fetched_at
         FROM holder_snapshots
        WHERE mint = $1 AND fetched_at > now() - ($2 || ' minutes')::interval`,
      [mint, ttlMinutes],
    );
    const r = rows[0];
    if (r === undefined) return null;
    return {
      mint: r.mint,
      topHolderPct: r.top_holder_pct,
      top10Pct: r.top10_pct,
      programOwnedPct: r.program_owned_pct,
      holderCount: r.holder_count,
      fetchedAt: new Date(r.fetched_at).toISOString(),
      rawSource: r.source,
    };
  }

  async saveHolders(h: HolderFacts): Promise<void> {
    await this.pool.query(
      `INSERT INTO holder_snapshots (mint, top_holder_pct, top10_pct, program_owned_pct, holder_count, source, fetched_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (mint) DO UPDATE SET
         top_holder_pct = EXCLUDED.top_holder_pct, top10_pct = EXCLUDED.top10_pct,
         program_owned_pct = EXCLUDED.program_owned_pct, holder_count = EXCLUDED.holder_count,
         source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at`,
      [h.mint, h.topHolderPct, h.top10Pct, h.programOwnedPct ?? null, h.holderCount, h.rawSource, h.fetchedAt],
    );
  }

  async unlabelled(limit: number): Promise<string[]> {
    const { rows } = await this.pool.query(
      `SELECT p.pool_address FROM pools p
         JOIN observations b ON b.pool_address = p.pool_address AND b.checkpoint = 't0'
         LEFT JOIN outcomes o ON o.pool_address = p.pool_address
        WHERE o.pool_address IS NULL OR o.label = 'pending'
        ORDER BY p.first_seen ASC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => r.pool_address);
  }

  async saveOutcome(poolAddress: string, v: Verdict): Promise<void> {
    await this.pool.query(
      `INSERT INTO outcomes (pool_address, label, reason, decided_at, decided_at_checkpoint,
                             baseline_liquidity_usd, baseline_price_usd,
                             worst_liquidity_drop_pct, worst_price_drop_pct)
       VALUES ($1,$2,$3,now(),$4,$5,$6,$7,$8)
       ON CONFLICT (pool_address) DO UPDATE SET
         label = EXCLUDED.label, reason = EXCLUDED.reason, decided_at = EXCLUDED.decided_at,
         decided_at_checkpoint = EXCLUDED.decided_at_checkpoint,
         worst_liquidity_drop_pct = EXCLUDED.worst_liquidity_drop_pct,
         worst_price_drop_pct = EXCLUDED.worst_price_drop_pct`,
      [poolAddress, v.label, v.reason, v.decidedAtCheckpoint, v.baselineLiquidityUsd, v.baselinePriceUsd, v.worstLiquidityDropPct, v.worstPriceDropPct],
    );
  }

  /** Read-only views for the public page. Nothing here writes. */
  async recentBriefs(limit: number): Promise<{ id: string; createdAt: string; sentAt: string | null; status: string; poolCount: number; body: string }[]> {
    const { rows } = await this.pool.query(
      `SELECT id::text, created_at, sent_at, status, pool_count, body
         FROM briefs ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map((r) => ({
      id: r.id,
      createdAt: new Date(r.created_at).toISOString(),
      sentAt: r.sent_at === null ? null : new Date(r.sent_at).toISOString(),
      status: r.status,
      poolCount: r.pool_count,
      body: r.body,
    }));
  }

  async recentScored(limit: number): Promise<ScoredPool[]> {
    const { rows } = await this.pool.query(
      `SELECT a.id, a.pool_address, p.name, a.score, a.verdict, a.coverage, a.assessed_at,
              o.label AS outcome_label
         FROM assessments a
         JOIN pools p USING (pool_address)
         LEFT JOIN outcomes o ON o.pool_address = a.pool_address
        ORDER BY a.assessed_at DESC LIMIT $1`,
      [limit],
    );
    if (rows.length === 0) return [];
    const { rows: findingRows } = await this.pool.query(
      `SELECT assessment_id, rule_id, evaluated, triggered, score, severity, test, explanation, evidence
         FROM findings WHERE assessment_id = ANY($1::bigint[]) ORDER BY triggered DESC, score DESC`,
      [rows.map((r) => r.id)],
    );
    const byAssessment = new Map<string, ScoredPool['findings']>();
    for (const f of findingRows) {
      const list = byAssessment.get(String(f.assessment_id)) ?? [];
      list.push({
        ruleId: f.rule_id, evaluated: f.evaluated, triggered: f.triggered, score: f.score,
        severity: f.severity, test: f.test, explanation: f.explanation,
        evidence: f.evidence as { source: string; field: string; value: unknown; fetchedAt: string }[],
      });
      byAssessment.set(String(f.assessment_id), list);
    }
    return rows.map((r) => ({
      poolAddress: r.pool_address,
      name: r.name,
      score: r.score,
      verdict: r.verdict,
      coverage: r.coverage,
      assessedAt: new Date(r.assessed_at).toISOString(),
      outcomeLabel: r.outcome_label ?? null,
      findings: byAssessment.get(String(r.id)) ?? [],
    }));
  }

  async close(): Promise<void> { await this.pool.end(); }
}
