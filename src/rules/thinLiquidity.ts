import { type Rule, type RuleContext, type Finding, triggered, notTriggered } from './types.ts';

export const THIN_LIQUIDITY_USD = 5_000;

/** Reserve below the floor means a small sell moves price a long way. */
export const thinLiquidity: Rule = {
  id: 'thin_liquidity',
  title: 'Pool reserve below floor',
  severity: 'high',
  weight: 20,
  evaluate(ctx: RuleContext): Finding {
    const reserve = ctx.pool.reserveUsd;
    const ev = [{ source: ctx.pool.rawSource, field: 'attributes.reserve_in_usd', value: reserve, fetchedAt: ctx.pool.fetchedAt }];
    if (reserve === null) {
      return notTriggered(this, 'reserve_in_usd === null', 'Reserve was not reported for this pool, so this rule did not run.', ev);
    }
    if (reserve >= THIN_LIQUIDITY_USD) {
      return notTriggered(this, `reserve_in_usd ${reserve} >= ${THIN_LIQUIDITY_USD}`, `Pool holds $${reserve.toLocaleString('en-US')} of reserve, above the $${THIN_LIQUIDITY_USD.toLocaleString('en-US')} floor.`, ev);
    }
    // Scale the score: at the floor it contributes nothing, at zero the full weight.
    const score = Math.round(this.weight * (1 - reserve / THIN_LIQUIDITY_USD));
    return triggered(
      this,
      score,
      `reserve_in_usd ${reserve} < ${THIN_LIQUIDITY_USD}`,
      `Pool holds only $${reserve.toLocaleString('en-US')} of reserve, below the $${THIN_LIQUIDITY_USD.toLocaleString('en-US')} floor, so exiting a position will move the price sharply.`,
      ev,
    );
  },
};
