import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

export const TOP_HOLDER_PCT_LIMIT = 25;

/** One wallet holding a large share can exit into the whole pool at once. */
export const holderConcentration: Rule = {
  id: 'holder_concentration',
  title: 'Supply concentrated in one wallet',
  severity: 'high',
  weight: 20,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.holders === null || ctx.holders.topHolderPct === null) {
      return unevaluated(this, 'holder distribution not available from this data source');
    }
    const pct = ctx.holders.topHolderPct;
    const ev = [{ source: ctx.holders.rawSource, field: 'top_holder_percentage', value: pct, fetchedAt: ctx.holders.fetchedAt }];
    if (pct <= TOP_HOLDER_PCT_LIMIT) {
      return passed(this, `top_holder_percentage ${pct} <= ${TOP_HOLDER_PCT_LIMIT}`, `Largest wallet holds ${pct}% of supply, within the ${TOP_HOLDER_PCT_LIMIT}% limit.`, ev);
    }
    const over = (pct - TOP_HOLDER_PCT_LIMIT) / (100 - TOP_HOLDER_PCT_LIMIT);
    return triggered(
      this,
      Math.round(this.weight * Math.min(1, over)),
      `top_holder_percentage ${pct} > ${TOP_HOLDER_PCT_LIMIT}`,
      `Largest wallet holds ${pct}% of supply, above the ${TOP_HOLDER_PCT_LIMIT}% limit, so a single exit can drain the pool.`,
      ev,
    );
  },
};
