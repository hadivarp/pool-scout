import { loadConfig } from '../config.ts';
import { CoingeckoClient } from '../coingecko/client.ts';
import { SolanaRpc } from '../solana/rpc.ts';
import { assess, type Assessment } from '../rules/engine.ts';
import { Store } from '../db/index.ts';

export interface ScanResult { assessments: Assessment[]; screened: number }

export async function runScan(opts: { persist: boolean } = { persist: true }): Promise<ScanResult> {
  const cfg = loadConfig();
  const cg = new CoingeckoClient(cfg.coingecko);
  const rpc = new SolanaRpc(cfg.solanaRpcUrl);
  const store = opts.persist && cfg.databaseUrl ? new Store(cfg.databaseUrl) : null;

  const pools = await cg.newSolanaPools(cfg.scan.maxPoolsPerScan);
  const assessments: Assessment[] = [];

  for (const pool of pools) {
    // A failure on one pool must not sink the scan; record it as missing data.
    const mint = await rpc.mintFacts(pool.baseMint).catch(() => null);
    const holders = await cg.holders(pool.baseMint).catch(() => null);
    const a = assess({ pool, mint, holders, now: new Date() });
    assessments.push(a);
    if (store) {
      await store.upsertPool(pool);
      await store.saveAssessment(a);
    }
  }

  if (store) await store.close();
  assessments.sort((x, y) => y.score - x.score);
  return { assessments, screened: pools.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { assessments, screened } = await runScan({ persist: Boolean(process.env.DATABASE_URL) });
  console.log(`screened ${screened} pools`);
  for (const a of assessments) {
    console.log(`\n${a.verdict.padEnd(6)} ${String(a.score).padStart(3)}  ${a.name}  ${a.poolAddress}`);
    for (const f of a.findings.filter((x) => x.triggered)) {
      console.log(`   +${String(f.score).padStart(2)} ${f.ruleId}: ${f.test}`);
    }
  }
}
