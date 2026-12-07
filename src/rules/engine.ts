import { RULES } from './index.ts';
import type { Finding, Rule, RuleContext } from './types.ts';

export type Verdict = 'clear' | 'watch' | 'risky' | 'avoid';

export interface Assessment {
  poolAddress: string;
  name: string;
  score: number;
  verdict: Verdict;
  findings: Finding[];
  /** rules that could not run because their input was missing */
  skipped: string[];
  assessedAt: string;
}

export function verdictFor(score: number): Verdict {
  if (score >= 60) return 'avoid';
  if (score >= 35) return 'risky';
  if (score >= 15) return 'watch';
  return 'clear';
}

export function assess(ctx: RuleContext, rules: readonly Rule[] = RULES): Assessment {
  const findings = rules.map((rule) => rule.evaluate(ctx));
  const score = Math.min(100, findings.reduce((sum, f) => sum + f.score, 0));
  const skipped = findings.filter((f) => !f.triggered && f.evidence.length === 0).map((f) => f.ruleId);
  return {
    poolAddress: ctx.pool.poolAddress,
    name: ctx.pool.name,
    score,
    verdict: verdictFor(score),
    findings,
    skipped,
    assessedAt: ctx.now.toISOString(),
  };
}
