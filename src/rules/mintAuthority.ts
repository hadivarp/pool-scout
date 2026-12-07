import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

/**
 * A live mint authority means the deployer can still print supply at will.
 * Read straight from the Solana mint account, not from any aggregator's
 * opinion of it.
 */
export const mintAuthorityLive: Rule = {
  id: 'mint_authority_live',
  title: 'Mint authority still active',
  severity: 'critical',
  weight: 30,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.mint === null) {
      return unevaluated(this, 'mint account could not be read from Solana RPC');
    }
    const ev = [{ source: ctx.mint.rawSource, field: 'result.value.data.parsed.info.mintAuthority', value: ctx.mint.mintAuthority, fetchedAt: ctx.mint.fetchedAt }];
    if (ctx.mint.mintAuthority === null) {
      return passed(this, 'mintAuthority === null', 'Mint authority is revoked, so supply cannot be increased.', ev);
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
