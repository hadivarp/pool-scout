import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

export const DEV_BALANCE_PCT_LIMIT = 10;

/** What the deployer kept. Distinct from the top holder, which may be anyone. */
export const devHoldings: Rule = {
  id: 'dev_holdings',
  title: 'Deployer kept a large share of supply',
  severity: 'high',
  weight: 15,
  evaluate(ctx: RuleContext): Finding {
    const pct = ctx.dev?.devBalancePct ?? null;
    if (ctx.dev === null || pct === null) {
      return unevaluated(this, 'deployer balance not available from this data source');
    }
    const ev = [
      { source: ctx.dev.rawSource, field: 'audit.devBalancePercentage', value: pct, fetchedAt: ctx.dev.fetchedAt },
      { source: ctx.dev.rawSource, field: 'dev', value: ctx.dev.devAddress, fetchedAt: ctx.dev.fetchedAt },
    ];
    if (pct <= DEV_BALANCE_PCT_LIMIT) {
      return passed(this, `audit.devBalancePercentage ${pct.toFixed(2)} <= ${DEV_BALANCE_PCT_LIMIT}`, `Deployer holds ${pct.toFixed(2)}% of supply, within the ${DEV_BALANCE_PCT_LIMIT}% limit.`, ev);
    }
    const over = (pct - DEV_BALANCE_PCT_LIMIT) / (100 - DEV_BALANCE_PCT_LIMIT);
    return triggered(
      this,
      Math.max(1, Math.round(this.weight * Math.min(1, over))),
      `audit.devBalancePercentage ${pct.toFixed(2)} > ${DEV_BALANCE_PCT_LIMIT}`,
      `Deployer holds ${pct.toFixed(2)}% of supply, above the ${DEV_BALANCE_PCT_LIMIT}% limit, so the launch wallet can exit into the pool.`,
      ev,
    );
  },
};
