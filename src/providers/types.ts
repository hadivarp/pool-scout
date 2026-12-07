import type { DevFacts, HolderFacts, PoolSnapshot } from '../rules/types.ts';

export type { DevFacts };

export interface ProviderResult {
  pools: PoolSnapshot[];
  /** keyed by base mint; absent means the provider does not supply it */
  holders: Map<string, HolderFacts>;
  dev: Map<string, DevFacts>;
}

export interface PoolDataProvider {
  readonly id: string;
  /** shown wherever this provider's data is displayed */
  readonly attribution: string;
  newPools(limit: number): Promise<ProviderResult>;
}
