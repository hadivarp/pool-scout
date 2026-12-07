import { type Rule, type RuleContext, type Finding, triggered, passed, unevaluated } from './types.ts';

/** A live freeze authority can freeze any holder's token account, blocking sells. */
export const freezeAuthorityLive: Rule = {
  id: 'freeze_authority_live',
  title: 'Freeze authority still active',
  severity: 'high',
  weight: 25,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.mint === null) {
      return unevaluated(this, 'mint account could not be read from Solana RPC');
    }
    const ev = [{ source: ctx.mint.rawSource, field: 'result.value.data.parsed.info.freezeAuthority', value: ctx.mint.freezeAuthority, fetchedAt: ctx.mint.fetchedAt }];
    if (ctx.mint.freezeAuthority === null) {
      return passed(this, 'freezeAuthority === null', 'Freeze authority is revoked, so holder accounts cannot be frozen.', ev);
    }
    return triggered(
      this,
      this.weight,
      `freezeAuthority === "${ctx.mint.freezeAuthority}" (expected null)`,
      `Freeze authority is still held by ${ctx.mint.freezeAuthority}, which can freeze holder accounts and block selling.`,
      ev,
    );
  },
};
