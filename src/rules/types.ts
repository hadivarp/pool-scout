export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

/**
 * A single traceable fact. Every number the scout reports must carry one of
 * these, so a reader can go back to the exact response field it came from.
 */
export interface Evidence {
  /** e.g. "coingecko:/networks/solana/new_pools" or "solana-rpc:getAccountInfo" */
  source: string;
  /** dotted path into that response, e.g. "attributes.reserve_in_usd" */
  field: string;
  /** the raw value exactly as returned, before any formatting */
  value: unknown;
  /** ISO-8601, when the call that produced this value returned */
  fetchedAt: string;
}

export interface Finding {
  ruleId: string;
  title: string;
  triggered: boolean;
  /** 0-100 contribution to the pool's risk score; 0 when not triggered */
  score: number;
  severity: Severity;
  /** the comparison that decided it, in words: "reserve_in_usd 812.44 < 5000" */
  test: string;
  evidence: Evidence[];
  /** one sentence, built only from real values; never a guess */
  explanation: string;
}

export interface PoolSnapshot {
  poolAddress: string;
  name: string;
  dex: string;
  createdAt: string;
  baseMint: string;
  quoteMint: string;
  reserveUsd: number | null;
  fdvUsd: number | null;
  volumeUsd: Record<string, number | null>;
  transactions: Record<string, { buys: number; sells: number; buyers: number; sellers: number } | undefined>;
  priceChangePct: Record<string, number | null>;
  fetchedAt: string;
  rawSource: string;
}

export interface MintFacts {
  mint: string;
  ownerProgram: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string;
  decimals: number;
  extensions: string[];
  fetchedAt: string;
  rawSource: string;
}

export interface HolderFacts {
  mint: string;
  topHolderPct: number | null;
  top10Pct: number | null;
  holderCount: number | null;
  fetchedAt: string;
  rawSource: string;
}

export interface RuleContext {
  pool: PoolSnapshot;
  mint: MintFacts | null;
  holders: HolderFacts | null;
  now: Date;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  /** max score this rule can contribute when it fires */
  weight: number;
  evaluate(ctx: RuleContext): Finding;
}

export function notTriggered(rule: Rule, test: string, explanation: string, evidence: Evidence[]): Finding {
  return { ruleId: rule.id, title: rule.title, triggered: false, score: 0, severity: rule.severity, test, evidence, explanation };
}

export function triggered(rule: Rule, score: number, test: string, explanation: string, evidence: Evidence[]): Finding {
  return { ruleId: rule.id, title: rule.title, triggered: true, score, severity: rule.severity, test, evidence, explanation };
}
