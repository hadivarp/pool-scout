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
  /**
   * False when the rule could not run because its input was missing. A rule
   * that did not run must never be read as a pass, so this is explicit rather
   * than inferred from whether evidence happens to be present.
   */
  evaluated: boolean;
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
  priceUsd: number | null;
  fdvUsd: number | null;
  volumeUsd: Record<string, number | null>;
  /**
   * Per-window trade counts. `traders` is the count of DISTINCT wallets, which
   * is what the churn check needs; it is null when the source does not report
   * one. It is deliberately not modelled as buyers + sellers: Jupiter reports
   * a single `numTraders` and no side split, and an earlier shape stored that
   * total in `buyers` with a hard zero in `sellers`, which published evidence
   * reading "35 sells, 0 sellers" and could have double counted the moment any
   * source filled both sides.
   */
  transactions: Record<string, { buys: number; sells: number; traders: number | null } | undefined>;
  priceChangePct: Record<string, number | null>;
  fetchedAt: string;
  rawSource: string;
  /**
   * What the source called each value, keyed by the snapshot's own property
   * name. Providers differ, so a finding must cite the path its provider used
   * rather than a path borrowed from another API.
   */
  fieldPaths: Record<string, string>;
}

export interface MintFacts {
  mint: string;
  ownerProgram: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  supply: string;
  decimals: number;
  extensions: string[];
  /** keyed by extension name, the `state` object exactly as the RPC returned it */
  extensionState: Record<string, unknown>;
  fetchedAt: string;
  rawSource: string;
}

export interface HolderFacts {
  mint: string;
  /** share held by the single largest wallet; null when the source has no such field */
  topHolderPct: number | null;
  top10Pct: number | null;
  /**
   * Share sitting in program-controlled accounts — a pool vault, a bonding
   * curve, an escrow — and therefore excluded from the wallet shares above.
   * Absent when the source reports holder shares without saying what they
   * include, which is most aggregators.
   */
  programOwnedPct?: number | null;
  holderCount: number | null;
  fetchedAt: string;
  rawSource: string;
}

/** Signals about the wallet that deployed the token. */
export interface DevFacts {
  devAddress: string | null;
  /** how many tokens this deployer has minted before, if the source reports it */
  priorMints: number | null;
  devBalancePct: number | null;
  launchpad: string | null;
  fetchedAt: string;
  rawSource: string;
}

export interface RuleContext {
  pool: PoolSnapshot;
  mint: MintFacts | null;
  holders: HolderFacts | null;
  dev: DevFacts | null;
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

/** The rule ran against real values and nothing was wrong. */
export function passed(rule: Rule, test: string, explanation: string, evidence: Evidence[]): Finding {
  return { ruleId: rule.id, title: rule.title, evaluated: true, triggered: false, score: 0, severity: rule.severity, test, evidence, explanation };
}

/** The rule could not run. Reported as a gap, never as a clean result. */
export function unevaluated(rule: Rule, reason: string, evidence: Evidence[] = []): Finding {
  return {
    ruleId: rule.id, title: rule.title, evaluated: false, triggered: false, score: 0,
    severity: rule.severity, test: reason,
    explanation: `Not evaluated: ${reason}.`, evidence,
  };
}

export function triggered(rule: Rule, score: number, test: string, explanation: string, evidence: Evidence[]): Finding {
  return { ruleId: rule.id, title: rule.title, evaluated: true, triggered: true, score, severity: rule.severity, test, evidence, explanation };
}
