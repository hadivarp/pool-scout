import type { HolderFacts, PoolSnapshot } from '../rules/types.ts';
import type { DevFacts, PoolDataProvider, ProviderResult, TokenMetrics } from './types.ts';

const JUPITER_BASE = 'https://lite-api.jup.ag';
const WSOL = 'So11111111111111111111111111111111111111112';

interface JupStats { buyVolume?: number; sellVolume?: number; numBuys?: number; numSells?: number; numTraders?: number }

interface JupToken {
  id: string; name?: string; symbol?: string; decimals?: number; dev?: string;
  tokenProgram?: string; launchpad?: string; fdv?: number; mcap?: number;
  liquidity?: number; holderCount?: number; usdPrice?: number;
  organicScore?: number; organicScoreLabel?: string; tags?: string[];
  firstPool?: { id?: string; createdAt?: string }; createdAt?: string;
  audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean; devBalancePercentage?: number; devMints?: number };
  stats1h?: JupStats;
}

/**
 * Discovery without CoinGecko, and without any credential.
 *
 *   /tokens/v2/recent          -> the new-mint feed
 *   /tokens/v2/search?query=.. -> one batched call enriching every mint with
 *                                 liquidity, holder count and deployer history
 *
 * Authorities still come from Solana RPC, so the two heaviest rules never rest
 * on an aggregator's summary of chain state. Jupiter reports its own
 * mintAuthorityDisabled flag; we deliberately do not use it as the source of
 * truth, only the chain.
 */
export class JupiterProvider implements PoolDataProvider {
  readonly id = 'jupiter';
  readonly attribution = 'Token and liquidity data from Jupiter — https://jup.ag';

  async newPools(limit: number): Promise<ProviderResult> {
    const recent = await this.json<JupToken[]>('/tokens/v2/recent');
    const fetchedAt = new Date().toISOString();
    const head = recent.slice(0, limit);
    if (head.length === 0) return { pools: [], holders: new Map(), dev: new Map() };

    // One call for the whole batch keeps us well inside the keyless rate limit.
    const mints = head.map((t) => t.id);
    const enriched = await this.json<JupToken[]>(`/tokens/v2/search?query=${mints.join(',')}`).catch(() => []);
    const byMint = new Map(enriched.map((t) => [t.id, t]));
    const enrichedAt = new Date().toISOString();

    const pools: PoolSnapshot[] = [];
    const holders = new Map<string, HolderFacts>();
    const dev = new Map<string, DevFacts>();

    for (const base of head) {
      const t: JupToken = { ...base, ...(byMint.get(base.id) ?? {}) };
      const seenAt = byMint.has(base.id) ? enrichedAt : fetchedAt;
      const source = byMint.has(base.id) ? 'jupiter:/tokens/v2/search' : 'jupiter:/tokens/v2/recent';
      const s = t.stats1h;

      pools.push({
        poolAddress: t.firstPool?.id ?? t.id,
        name: `${t.symbol ?? '?'} (${t.name ?? 'unnamed'})`,
        dex: t.launchpad ?? 'unknown',
        createdAt: t.firstPool?.createdAt ?? t.createdAt ?? '',
        baseMint: t.id,
        quoteMint: WSOL,
        reserveUsd: t.liquidity ?? null,
        priceUsd: t.usdPrice ?? null,
        fdvUsd: t.fdv ?? null,
        volumeUsd: { h1: s === undefined ? null : (s.buyVolume ?? 0) + (s.sellVolume ?? 0) },
        transactions: {
          h1: s === undefined ? undefined : {
            buys: s.numBuys ?? 0,
            sells: s.numSells ?? 0,
            // Jupiter reports one distinct-wallet count and no side split
            // (stats1h carries numTraders and numNetBuyers, never numSellers),
            // so an absent value is passed through as unknown rather than as
            // a zero the rules would read as a measurement.
            traders: s.numTraders ?? null,
          },
        },
        priceChangePct: {},
        fetchedAt: seenAt,
        rawSource: source,
        fieldPaths: {
          reserveUsd: 'liquidity',
          priceUsd: 'usdPrice',
          transactionsH1: 'stats1h',
          volumeH1: 'stats1h.buyVolume+sellVolume',
          fdvUsd: 'fdv',
        },
      });

      if (t.holderCount !== undefined || t.audit?.devBalancePercentage !== undefined) {
        holders.set(t.id, {
          mint: t.id,
          topHolderPct: null, // Jupiter does not expose a top-holder share

          top10Pct: null,
          holderCount: t.holderCount ?? null,
          fetchedAt: seenAt,
          rawSource: source,
        });
      }

      dev.set(t.id, {
        devAddress: t.dev ?? null,
        priorMints: t.audit?.devMints ?? null,
        devBalancePct: t.audit?.devBalancePercentage ?? null,
        launchpad: t.launchpad ?? null,
        fetchedAt: seenAt,
        rawSource: source,
      });
    }

    return { pools, holders, dev };
  }

  /** Batched; up to `BATCH` mints per call to stay inside the keyless limit. */
  async metrics(mints: string[]): Promise<Map<string, TokenMetrics>> {
    const BATCH = 50;
    const out = new Map<string, TokenMetrics>();
    for (const mint of mints) {
      out.set(mint, { mint, found: false, liquidityUsd: null, priceUsd: null, holderCount: null, source: 'jupiter:/tokens/v2/search' });
    }
    for (let i = 0; i < mints.length; i += BATCH) {
      const slice = mints.slice(i, i + BATCH);
      const found = await this.json<JupToken[]>(`/tokens/v2/search?query=${slice.join(',')}`).catch(() => []);
      for (const t of found) {
        out.set(t.id, {
          mint: t.id,
          found: true,
          liquidityUsd: t.liquidity ?? null,
          priceUsd: t.usdPrice ?? null,
          holderCount: t.holderCount ?? null,
          source: 'jupiter:/tokens/v2/search',
        });
      }
    }
    return out;
  }

  private async json<T>(path: string): Promise<T> {
    const res = await fetch(`${JUPITER_BASE}${path}`, { headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`Jupiter ${res.status} ${res.statusText} for ${path}`);
    return (await res.json()) as T;
  }
}
