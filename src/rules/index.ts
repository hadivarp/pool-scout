import type { Rule } from './types.ts';
import { mintAuthorityLive } from './mintAuthority.ts';
import { freezeAuthorityLive } from './freezeAuthority.ts';
import { riskyTokenExtensions } from './tokenExtensions.ts';
import { thinLiquidity } from './thinLiquidity.ts';
import { holderConcentration } from './holderConcentration.ts';
import { fewHolders } from './fewHolders.ts';
import { devHoldings } from './devHoldings.ts';
import { serialDeployer } from './serialDeployer.ts';
import { abnormalEarlyTrades } from './abnormalEarlyTrades.ts';

/**
 * Registry order is report order: chain facts first, then supply distribution,
 * then deployer history, then behaviour. Weights sum above 100 on purpose —
 * the engine caps the total, so a pool does not need every rule to fire to
 * reach the top band.
 */
export const RULES: readonly Rule[] = [
  mintAuthorityLive,
  freezeAuthorityLive,
  riskyTokenExtensions,
  thinLiquidity,
  holderConcentration,
  fewHolders,
  devHoldings,
  serialDeployer,
  abnormalEarlyTrades,
];

export {
  mintAuthorityLive, freezeAuthorityLive, riskyTokenExtensions, thinLiquidity,
  holderConcentration, fewHolders, devHoldings, serialDeployer, abnormalEarlyTrades,
};
export * from './types.ts';
