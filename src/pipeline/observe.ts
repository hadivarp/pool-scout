import { setDefaultResultOrder } from 'node:dns';
import { loadConfig } from '../config.ts';
import { Store } from '../db/index.ts';
import { makeProvider } from '../providers/index.ts';
import { CHECKPOINTS, label } from '../outcomes/label.ts';

// This host has no global IPv6 address, but DNS still answers with AAAA
// records. Node's fetch does its own address selection and ignores the
// system's gai.conf preference, so it is set explicitly here.
setDefaultResultOrder('ipv4first');

export interface ObserveResult {
  taken: Record<string, number>;
  labelled: Record<string, number>;
}

/**
 * Re-checks pools whose checkpoints have fallen due, then labels any pool whose
 * readings now settle the question. Runs independently of scanning so a slow
 * or failing re-check never delays discovery.
 */
export async function runObserve(opts: { limitPerCheckpoint?: number } = {}): Promise<ObserveResult> {
  const cfg = loadConfig();
  if (!cfg.databaseUrl) throw new Error('observe needs DATABASE_URL');
  const provider = makeProvider(cfg);
  const store = new Store(cfg.databaseUrl);
  const limit = opts.limitPerCheckpoint ?? 200;

  const taken: Record<string, number> = {};
  const labelled: Record<string, number> = {};

  try {
    for (const cp of CHECKPOINTS) {
      const due = await store.dueCheckpoints(cp.name, cp.afterMinutes, limit);
      let count = 0;
      if (due.length === 0) { taken[cp.name] = 0; continue; }

      const metrics = await provider.metrics(due.map((d) => d.baseMint));
      for (const d of due) {
        const m = metrics.get(d.baseMint);
        // A mint the provider did not return is recorded as not-found rather
        // than skipped: disappearing is an outcome, and skipping it would
        // leave the pool pending for ever.
        await store.recordObservation(d.poolAddress, d.baseMint, cp.name, d.dueAt, m ?? {
          found: false, liquidityUsd: null, priceUsd: null, holderCount: null, source: provider.id,
        });
        count += 1;
      }
      taken[cp.name] = count;
    }

    for (const poolAddress of await store.unlabelled(2000)) {
      const verdict = label(await store.readingsFor(poolAddress));
      await store.saveOutcome(poolAddress, verdict);
      labelled[verdict.label] = (labelled[verdict.label] ?? 0) + 1;
    }
  } finally {
    await store.close();
  }

  return { taken, labelled };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { taken, labelled } = await runObserve();
  const t = Object.entries(taken).map(([k, v]) => `${k}=${v}`).join(' ') || 'none due';
  const l = Object.entries(labelled).map(([k, v]) => `${k}=${v}`).join(' ') || 'none';
  console.log(`observations taken: ${t}`);
  console.log(`labels written:     ${l}`);
}
