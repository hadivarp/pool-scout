import type { DevFacts, HolderFacts, PoolSnapshot } from '../rules/types.ts';

export type { DevFacts };

export interface ProviderResult {
  pools: PoolSnapshot[];
  /** keyed by base mint; absent means the provider does not supply it */
  holders: Map<string, HolderFacts>;
  dev: Map<string, DevFacts>;
}

/** A point-in-time reading used for outcome tracking, not for scoring. */
export interface TokenMetrics {
  mint: string;
  found: boolean;
  liquidityUsd: number | null;
  priceUsd: number | null;
  holderCount: number | null;
  source: string;
}

export interface PoolDataProvider {
  readonly id: string;
  /** shown wherever this provider's data is displayed */
  readonly attribution: string;
  newPools(limit: number): Promise<ProviderResult>;
  /**
   * Current readings for arbitrary mints. Used to re-check pools scored
   * earlier, so a mint absent from the result must come back found:false
   * rather than be dropped.
   */
  metrics(mints: string[]): Promise<Map<string, TokenMetrics>>;
}
