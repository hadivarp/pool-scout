import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

export const THIN_LIQUIDITY_USD = 5_000;

/** Reserve below the floor means a small sell moves price a long way. */
export const thinLiquidity: Rule = {
  id: 'thin_liquidity',
  title: 'Pool reserve below floor',
  severity: 'high',
  weight: 15,
  evaluate(ctx: RuleContext): Finding {
    const reserve = ctx.pool.reserveUsd;
    const path = ctx.pool.fieldPaths.reserveUsd ?? 'reserveUsd';
    const ev = [{ source: ctx.pool.rawSource, field: path, value: reserve, fetchedAt: ctx.pool.fetchedAt }];
    if (reserve === null) {
      return unevaluated(this, 'pool reserve was not reported by the data source', ev);
    }
    if (reserve >= THIN_LIQUIDITY_USD) {
      return passed(this, `${path} ${reserve} >= ${THIN_LIQUIDITY_USD}`, `Pool holds $${reserve.toLocaleString('en-US')} of reserve, above the $${THIN_LIQUIDITY_USD.toLocaleString('en-US')} floor.`, ev);
    }
    // Scale the score: at the floor it contributes nothing, at zero the full weight.
    const score = Math.round(this.weight * (1 - reserve / THIN_LIQUIDITY_USD));
    return triggered(
      this,
      score,
      `${path} ${reserve} < ${THIN_LIQUIDITY_USD}`,
      `Pool holds only $${reserve.toLocaleString('en-US')} of reserve, below the $${THIN_LIQUIDITY_USD.toLocaleString('en-US')} floor, so exiting a position will move the price sharply.`,
      ev,
    );
  },
};
