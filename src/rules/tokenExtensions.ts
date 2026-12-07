import { type Rule, type RuleContext, type Finding, type Evidence, triggered, passed, unevaluated } from './types.ts';

/**
 * Token-2022 extensions that hand the issuer power over holders after launch.
 * Presence is the finding; the delegate or fee is quoted as evidence.
 */
export const RISKY_EXTENSIONS: Record<string, { points: number; why: string }> = {
  permanentDelegate: { points: 30, why: 'a permanent delegate can move or burn tokens from any holder account without consent' },
  transferHook: { points: 20, why: 'a transfer hook runs issuer-controlled code on every transfer and can block selling' },
  transferFeeConfig: { points: 12, why: 'a transfer fee is charged on every transfer and the issuer can raise it' },
  defaultAccountState: { points: 12, why: 'new holder accounts can be created frozen by default' },
  nonTransferable: { points: 30, why: 'the token cannot be transferred at all' },
  confidentialTransferMint: { points: 6, why: 'confidential transfers hide balances and flows from public analysis' },
};

export const riskyTokenExtensions: Rule = {
  id: 'risky_token_extension',
  title: 'Token-2022 extension grants post-launch control',
  severity: 'critical',
  weight: 30,
  evaluate(ctx: RuleContext): Finding {
    if (ctx.mint === null) {
      return unevaluated(this, 'mint account could not be read from Solana RPC');
    }
    const ev: Evidence[] = [{
      source: ctx.mint.rawSource,
      field: 'result.value.data.parsed.info.extensions[].extension',
      value: ctx.mint.extensions,
      fetchedAt: ctx.mint.fetchedAt,
    }];

    const hits = ctx.mint.extensions.filter((e) => e in RISKY_EXTENSIONS);
    if (hits.length === 0) {
      const note = ctx.mint.extensions.length === 0 ? 'no extensions' : `extensions present but none risky: ${ctx.mint.extensions.join(', ')}`;
      return passed(this, note, `Mint carries ${note}.`, ev);
    }

    for (const name of hits) {
      ev.push({
        source: ctx.mint.rawSource,
        field: `result.value.data.parsed.info.extensions[${name}].state`,
        value: ctx.mint.extensionState[name] ?? null,
        fetchedAt: ctx.mint.fetchedAt,
      });
    }

    const points = hits.reduce((sum, name) => sum + (RISKY_EXTENSIONS[name]?.points ?? 0), 0);
    const reasons = hits.map((name) => `${name}: ${RISKY_EXTENSIONS[name]?.why ?? 'unknown effect'}`);
    return triggered(
      this,
      Math.min(points, this.weight),
      `extensions include ${hits.join(', ')}`,
      `Mint carries ${hits.length === 1 ? 'an extension' : 'extensions'} that keep control after launch — ${reasons.join('; ')}.`,
      ev,
    );
  },
};
