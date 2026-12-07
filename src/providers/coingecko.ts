import { CoingeckoClient } from '../coingecko/client.ts';
import type { Config } from '../config.ts';
import type { HolderFacts } from '../rules/types.ts';
import type { DevFacts, PoolDataProvider, ProviderResult } from './types.ts';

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
}
