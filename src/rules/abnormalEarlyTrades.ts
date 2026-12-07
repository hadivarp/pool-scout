import { type Rule, type RuleContext, type Finding, type Evidence, triggered, notTriggered } from './types.ts';

export const MIN_TRADES_TO_JUDGE = 8;
export const TRADES_PER_TRADER_LIMIT = 3.0;
export const TURNOVER_RATIO_LIMIT = 2.0;

/**
 * Two early-life patterns that rarely come from organic demand:
 *
 *   a) churn   - many trades spread over very few distinct wallets, which is
 *                what self-trading looks like from the outside
 *   b) turnover- first-hour volume far larger than the reserve backing it
 *
 * Both are reported with the counts that produced them, never as a verdict
 * on intent.
 */
export const abnormalEarlyTrades: Rule = {
  id: 'abnormal_early_trades',
  title: 'Early trading pattern looks inorganic',
  severity: 'medium',
  weight: 20,
  evaluate(ctx: RuleContext): Finding {
    const tx = ctx.pool.transactions.h1;
    const volume = ctx.pool.volumeUsd.h1 ?? null;
    const reserve = ctx.pool.reserveUsd;
    const ev: Evidence[] = [
      { source: ctx.pool.rawSource, field: 'attributes.transactions.h1', value: tx, fetchedAt: ctx.pool.fetchedAt },
      { source: ctx.pool.rawSource, field: 'attributes.volume_usd.h1', value: volume, fetchedAt: ctx.pool.fetchedAt },
      { source: ctx.pool.rawSource, field: 'attributes.reserve_in_usd', value: reserve, fetchedAt: ctx.pool.fetchedAt },
    ];

    if (tx === undefined) {
      return notTriggered(this, 'transactions.h1 missing', 'No first-hour trade counts were reported, so this rule did not run.', ev);
    }

    const trades = tx.buys + tx.sells;
    const traders = Math.max(tx.buyers + tx.sellers, 0);
    if (trades < MIN_TRADES_TO_JUDGE) {
      return notTriggered(this, `trades ${trades} < ${MIN_TRADES_TO_JUDGE}`, `Only ${trades} trades in the first hour, too few to judge the pattern.`, ev);
    }

    const reasons: string[] = [];
    let score = 0;

    if (traders > 0) {
      const perTrader = trades / traders;
      if (perTrader > TRADES_PER_TRADER_LIMIT) {
        score += Math.round(this.weight * 0.6);
        reasons.push(`${trades} trades across ${traders} wallet slots (${perTrader.toFixed(1)} per wallet, limit ${TRADES_PER_TRADER_LIMIT})`);
      }
    }

    if (volume !== null && reserve !== null && reserve > 0) {
      const turnover = volume / reserve;
      if (turnover > TURNOVER_RATIO_LIMIT) {
        score += Math.round(this.weight * 0.4);
        reasons.push(`first-hour volume $${volume.toLocaleString('en-US')} is ${turnover.toFixed(1)}x the $${reserve.toLocaleString('en-US')} reserve (limit ${TURNOVER_RATIO_LIMIT}x)`);
      }
    }

    if (reasons.length === 0) {
      return notTriggered(this, `trades ${trades}, wallets ${traders}`, `First-hour activity (${trades} trades, ${traders} wallet slots) is within both thresholds.`, ev);
    }

    return triggered(
      this,
      Math.min(score, this.weight),
      reasons.join('; '),
      `Early trading looks inorganic: ${reasons.join('; ')}.`,
      ev,
    );
  },
};
