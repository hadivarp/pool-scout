import { CoingeckoClient } from '../coingecko/client.ts';
import type { Config } from '../config.ts';
import type { HolderFacts } from '../rules/types.ts';
import type { DevFacts, PoolDataProvider, ProviderResult, TokenMetrics } from './types.ts';

/** The hackathon path. Kept behind the same interface as the keyless one. */
export class CoingeckoProvider implements PoolDataProvider {
  readonly id = 'coingecko';
  readonly attribution = CoingeckoClient.ATTRIBUTION;
  private readonly client: CoingeckoClient;

  constructor(cfg: Config['coingecko']) {
    this.client = new CoingeckoClient(cfg);
  }

  async newPools(limit: number): Promise<ProviderResult> {
    const pools = await this.client.newSolanaPools(limit);
    const holders = new Map<string, HolderFacts>();
    for (const p of pools) {
      const h = await this.client.holders(p.baseMint).catch(() => null);
      if (h) holders.set(p.baseMint, h);
    }
    return { pools, holders, dev: new Map<string, DevFacts>() };
  }

  /**
   * Not implemented for this provider. Outcome tracking needs one reading per
   * mint on demand, and the onchain pool endpoints here are keyed by pool
   * rather than mint. Returning every mint as not-found would fabricate
   * evidence of disappearance, so the observer refuses to run instead.
   */
  async metrics(_mints: string[]): Promise<Map<string, TokenMetrics>> {
    throw new Error('outcome tracking requires POOL_PROVIDER=jupiter; the coingecko provider has no per-mint metrics lookup');
  }
}
