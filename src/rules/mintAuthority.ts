import { type Rule, type RuleContext, type Finding, triggered, notTriggered } from './types.ts';

/**
 * A live mint authority means the deployer can still print supply at will.
 * Read straight from the Solana mint account, not from any aggregator's
 * opinion of it.
 */
export const mintAuthorityLive: Rule = {
  id: 'mint_authority_live',
  title: 'Mint authority still active',
  severity: 'critical',
  weight: 35,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.mint === null) {
      return notTriggered(this, 'mint account not read', 'Mint account could not be read, so this rule did not run.', []);
    }
    const ev = [{ source: ctx.mint.rawSource, field: 'result.value.data.parsed.info.mintAuthority', value: ctx.mint.mintAuthority, fetchedAt: ctx.mint.fetchedAt }];
    if (ctx.mint.mintAuthority === null) {
      return notTriggered(this, 'mintAuthority === null', 'Mint authority is revoked, so supply cannot be increased.', ev);
    }
    return triggered(
      this,
      this.weight,
      `mintAuthority === "${ctx.mint.mintAuthority}" (expected null)`,
      `Mint authority is still held by ${ctx.mint.mintAuthority}, which can mint new supply at any time.`,
      ev,
    );
  },
};
