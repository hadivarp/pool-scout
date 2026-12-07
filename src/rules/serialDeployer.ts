import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

export const PRIOR_MINTS_NOTABLE = 10;
export const PRIOR_MINTS_SEVERE = 100;

/**
 * A wallet that has launched many tokens before is not proof of anything on its
 * own, but it is the single cheapest separator between a one-off project and a
 * launch mill. Scored on a curve so 12 prior mints and 900 do not read alike.
 */
export const serialDeployer: Rule = {
  id: 'serial_deployer',
  title: 'Deployer has launched many tokens before',
  severity: 'medium',
  weight: 15,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.dev === null || ctx.dev.priorMints === null) {
      return unevaluated(this, 'deployer history not available from this data source');
    }
    const n = ctx.dev.priorMints;
    const ev = [
      { source: ctx.dev.rawSource, field: 'audit.devMints', value: n, fetchedAt: ctx.dev.fetchedAt },
      { source: ctx.dev.rawSource, field: 'dev', value: ctx.dev.devAddress, fetchedAt: ctx.dev.fetchedAt },
    ];
    if (n < PRIOR_MINTS_NOTABLE) {
      return passed(this, `audit.devMints ${n} < ${PRIOR_MINTS_NOTABLE}`, `Deployer has launched ${n} token${n === 1 ? '' : 's'} before, below the ${PRIOR_MINTS_NOTABLE} mark.`, ev);
    }
    // log scale between the two marks so the curve flattens at the top
    const span = Math.log10(PRIOR_MINTS_SEVERE) - Math.log10(PRIOR_MINTS_NOTABLE);
    const over = (Math.log10(n) - Math.log10(PRIOR_MINTS_NOTABLE)) / span;
    return triggered(
      this,
      Math.max(1, Math.round(this.weight * Math.min(1, over))),
      `audit.devMints ${n} >= ${PRIOR_MINTS_NOTABLE}`,
      `Deployer ${ctx.dev.devAddress ?? 'unknown'} has launched ${n} tokens before this one.`,
      ev,
    );
  },
};
