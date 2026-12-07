import { loadConfig } from '../config.ts';
import { SolanaRpc } from '../solana/rpc.ts';
import { assess, type Assessment } from '../rules/engine.ts';
import { Store } from '../db/index.ts';
import { makeProvider } from '../providers/index.ts';

export interface ScanResult { assessments: Assessment[]; screened: number; stored: number; providerId: string; attribution: string }

export async function runScan(opts: { persist: boolean } = { persist: true }): Promise<ScanResult> {
  const cfg = loadConfig();
  const provider = makeProvider(cfg);
  const rpc = new SolanaRpc(cfg.solanaRpcUrl);
  const store = opts.persist && cfg.databaseUrl ? new Store(cfg.databaseUrl) : null;

  const { pools, holders, dev } = await provider.newPools(cfg.scan.maxPoolsPerScan);
  const assessments: Assessment[] = [];
  let stored = 0;

  for (const pool of pools) {
    // Authorities always come from chain, whichever provider found the pool.
    // A failure on one pool must not sink the scan; it becomes missing data.
    const mint = await rpc.mintFacts(pool.baseMint).catch(() => null);
    const a = assess({
      pool,
      mint,
      holders: holders.get(pool.baseMint) ?? null,
      dev: dev.get(pool.baseMint) ?? null,
      now: new Date(),
    });
    assessments.push(a);
    if (store) {
      await store.upsertPool(pool);
      // t0 is the reading the outcome labels are measured against, so it is
      // written from the same snapshot that was scored, not re-fetched later.
      await store.recordBaseline(pool.poolAddress, pool.baseMint, Math.ceil(cfg.scan.intervalSeconds / 60) + 2, {
        found: true,
        liquidityUsd: pool.reserveUsd,
        priceUsd: pool.priceUsd,
        holderCount: holders.get(pool.baseMint)?.holderCount ?? null,
        source: pool.rawSource,
      });
      if (await store.saveIfChanged(a)) stored += 1;
    }
  }

  if (store) {
    await store.prune(cfg.scan.retentionDays);
    await store.close();
  }
  assessments.sort((x, y) => y.score - x.score);
  return { assessments, screened: pools.length, stored, providerId: provider.id, attribution: provider.attribution };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { assessments, screened, stored, providerId } = await runScan({ persist: Boolean(process.env.DATABASE_URL) });
  console.log(`provider=${providerId}  screened ${screened} pools, stored ${stored} changed`);
  for (const a of assessments) {
    console.log(`\n${a.verdict.padEnd(6)} ${String(a.score).padStart(3)}  ${a.name}  ${a.poolAddress}`);
    for (const f of a.findings.filter((x) => x.triggered)) {
      console.log(`   +${String(f.score).padStart(2)} ${f.ruleId}: ${f.test}`);
    }
    if (a.skipped.length > 0) console.log(`   -- not evaluated: ${a.skipped.join(', ')}`);
  }
}
