import type { Config } from '../config.ts';
import type { PoolSnapshot, HolderFacts } from '../rules/types.ts';

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function mapRecord(src: Record<string, unknown> | undefined): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const [k, v] of Object.entries(src ?? {})) out[k] = num(v);
  return out;
}

export class CoingeckoClient {
  readonly cfg: Config['coingecko'];
  constructor(cfg: Config['coingecko']) {
    this.cfg = cfg;
  }

  /** Attribution string required wherever this data is displayed. */
  static readonly ATTRIBUTION = 'Data provided by CoinGecko — https://www.coingecko.com';

  private async get(path: string): Promise<{ json: unknown; source: string; fetchedAt: string }> {
    const url = `${this.cfg.baseUrl}${path}`;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (this.cfg.headerName && this.cfg.apiKey) headers[this.cfg.headerName] = this.cfg.apiKey;
    const res = await fetch(url, { headers });
    const fetchedAt = new Date().toISOString();
    if (!res.ok) throw new Error(`CoinGecko ${res.status} ${res.statusText} for ${path}`);
    return { json: await res.json(), source: `coingecko:${path}`, fetchedAt };
  }

  async newSolanaPools(limit: number): Promise<PoolSnapshot[]> {
    const { json, source, fetchedAt } = await this.get('/networks/solana/new_pools?page=1');
    const data = (json as { data?: unknown[] }).data ?? [];
    return data.slice(0, limit).map((raw) => {
      const p = raw as { attributes: Record<string, unknown>; relationships: Record<string, { data?: { id?: string } }> };
      const a = p.attributes;
      const stripNetwork = (id: string | undefined): string => (id ?? '').replace(/^solana_/, '');
      return {
        poolAddress: String(a.address ?? ''),
        name: String(a.name ?? ''),
        dex: p.relationships?.dex?.data?.id ?? 'unknown',
        createdAt: String(a.pool_created_at ?? ''),
        baseMint: stripNetwork(p.relationships?.base_token?.data?.id),
        quoteMint: stripNetwork(p.relationships?.quote_token?.data?.id),
        reserveUsd: num(a.reserve_in_usd),
        priceUsd: num(a.base_token_price_usd),
        fdvUsd: num(a.fdv_usd),
        volumeUsd: mapRecord(a.volume_usd as Record<string, unknown>),
        transactions: (a.transactions ?? {}) as PoolSnapshot['transactions'],
        priceChangePct: mapRecord(a.price_change_percentage as Record<string, unknown>),
        fetchedAt,
        rawSource: source,
        fieldPaths: {
          reserveUsd: 'attributes.reserve_in_usd',
          priceUsd: 'attributes.base_token_price_usd',
          transactionsH1: 'attributes.transactions.h1',
          volumeH1: 'attributes.volume_usd.h1',
          fdvUsd: 'attributes.fdv_usd',
        },
      } satisfies PoolSnapshot;
    });
  }

  /**
   * Holder distribution. The public tier does not expose it; returning null
   * makes the holder rule report itself as skipped rather than guess.
   */
  async holders(mint: string): Promise<HolderFacts | null> {
    if (this.cfg.tier === 'public') return null;
    const { json, source, fetchedAt } = await this.get(`/networks/solana/tokens/${mint}/info`);
    const a = (json as { data?: { attributes?: Record<string, unknown> } }).data?.attributes ?? {};
    return {
      mint,
      topHolderPct: num(a.top_holder_percentage),
      top10Pct: num(a.top_10_holder_percentage),
      holderCount: num(a.holders_count),
      fetchedAt,
      rawSource: source,
    };
  }
}
