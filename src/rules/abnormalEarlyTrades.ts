import { type Rule, type RuleContext, type Finding, type Evidence, triggered, passed, unevaluated } from './types.ts';
import { num, usd } from '../format.ts';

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
  weight: 15,
  evaluate(ctx: RuleContext): Finding {
    const tx = ctx.pool.transactions.h1;
    const volume = ctx.pool.volumeUsd.h1 ?? null;
    const reserve = ctx.pool.reserveUsd;
    const fp = ctx.pool.fieldPaths;
    const ev: Evidence[] = [
      { source: ctx.pool.rawSource, field: fp.transactionsH1 ?? 'transactions.h1', value: tx, fetchedAt: ctx.pool.fetchedAt },
      { source: ctx.pool.rawSource, field: fp.volumeH1 ?? 'volumeUsd.h1', value: volume, fetchedAt: ctx.pool.fetchedAt },
      { source: ctx.pool.rawSource, field: fp.reserveUsd ?? 'reserveUsd', value: reserve, fetchedAt: ctx.pool.fetchedAt },
    ];

    if (tx === undefined) {
      return unevaluated(this, 'no first-hour trade counts reported by the data source', ev);
    }

    const trades = tx.buys + tx.sells;
    if (trades < MIN_TRADES_TO_JUDGE) {
      return unevaluated(this, `only ${trades} trades in the first hour, too few to judge the pattern (need ${MIN_TRADES_TO_JUDGE})`, ev);
    }

    // A distinct-wallet count must be positive and cannot exceed the number of
    // trades those wallets made. Anything else is the source not reporting it,
    // whatever value it put in the field, and an unreported count must not be
    // read as "nobody traded" — that would divide by a fiction.
    const reported = tx.traders;
    const traders = reported !== null && reported > 0 && reported <= trades ? reported : null;

    const turnoverKnown = volume !== null && reserve !== null && reserve > 0;
    if (traders === null && !turnoverKnown) {
      return unevaluated(this, 'neither a usable distinct-trader count nor a reserve was reported, so neither half of this rule can be judged', ev);
    }

    const reasons: string[] = [];
    const gaps: string[] = [];
    let score = 0;

    if (traders === null) {
      gaps.push('the churn half could not be judged: no usable distinct-trader count');
    } else {
      const perTrader = trades / traders;
      if (perTrader > TRADES_PER_TRADER_LIMIT) {
        score += Math.round(this.weight * 0.6);
        reasons.push(`${trades} trades across ${traders} distinct wallets (${perTrader.toFixed(1)} per wallet, limit ${TRADES_PER_TRADER_LIMIT})`);
      }
    }

    if (!turnoverKnown) {
      gaps.push('the turnover half could not be judged: no first-hour volume against a positive reserve');
    } else {
      const turnover = (volume as number) / (reserve as number);
      if (turnover > TURNOVER_RATIO_LIMIT) {
        score += Math.round(this.weight * 0.4);
        reasons.push(`first-hour volume ${usd(volume as number)} is ${num(Number(turnover.toFixed(1)))}x the ${usd(reserve as number)} reserve (limit ${TURNOVER_RATIO_LIMIT}x)`);
      }
    }

    if (reasons.length === 0) {
      const wallets = traders === null ? 'an unreported number of wallets' : `${traders} distinct wallets`;
      const suffix = gaps.length > 0 ? ` (${gaps.join('; ')})` : '';
      return passed(this, `trades ${trades}, wallets ${traders ?? 'unknown'}`, `First-hour activity (${trades} trades across ${wallets}) is within the thresholds that could be checked${suffix}.`, ev);
    }

    return triggered(
      this,
      Math.min(score, this.weight),
      reasons.join('; '),
      `Early trading looks inorganic: ${reasons.join('; ')}${gaps.length > 0 ? `. ${gaps.join('; ')}` : ''}.`,
      ev,
    );
  },
};
