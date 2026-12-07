import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

export const MIN_HOLDERS = 25;

/**
 * Holder count is the concentration signal available when no top-holder share
 * is published: a token held by three wallets is concentrated whatever the
 * split between them.
 */
export const fewHolders: Rule = {
  id: 'few_holders',
  title: 'Very few distinct holders',
  severity: 'medium',
  weight: 10,
  evaluate(ctx: RuleContext): Finding {
    const count = ctx.holders?.holderCount ?? null;
    if (ctx.holders === null || count === null) {
      return unevaluated(this, 'holder count not available from this data source');
    }
    const ev = [{ source: ctx.holders.rawSource, field: 'holderCount', value: count, fetchedAt: ctx.holders.fetchedAt }];
    if (count >= MIN_HOLDERS) {
      return passed(this, `holderCount ${count} >= ${MIN_HOLDERS}`, `Token has ${count} holders, at or above the ${MIN_HOLDERS} floor.`, ev);
    }
    return triggered(
      this,
      Math.max(1, Math.round(this.weight * (1 - count / MIN_HOLDERS))),
      `holderCount ${count} < ${MIN_HOLDERS}`,
      `Token has only ${count} holder${count === 1 ? '' : 's'}, below the ${MIN_HOLDERS} floor, so supply sits with a handful of wallets.`,
      ev,
    );
  },
};
