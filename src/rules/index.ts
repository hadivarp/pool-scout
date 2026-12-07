import type { Rule } from './types.ts';
import { mintAuthorityLive } from './mintAuthority.ts';
import { freezeAuthorityLive } from './freezeAuthority.ts';
import { thinLiquidity } from './thinLiquidity.ts';
import { holderConcentration } from './holderConcentration.ts';
import { abnormalEarlyTrades } from './abnormalEarlyTrades.ts';

/** Registry order is report order. */
export const RULES: readonly Rule[] = [
  mintAuthorityLive,
  freezeAuthorityLive,
  thinLiquidity,
  holderConcentration,
  abnormalEarlyTrades,
];

export { mintAuthorityLive, freezeAuthorityLive, thinLiquidity, holderConcentration, abnormalEarlyTrades };
export * from './types.ts';
