# Evaluation

## Day 1 baseline — 7 Dec 2026, 189 assessments over 170 distinct pools

Firing rate per rule, measured on the live `jupiter` feed:

| Rule | Evaluated | Fired | Fire rate | Skipped |
|---|---:|---:|---:|---:|
| `thin_liquidity` | 174 | 159 | **91.4%** | 15 |
| `few_holders` | 20 | 17 | **85.0%** | 0 |
| `serial_deployer` | 20 | 15 | **75.0%** | 0 |
| `abnormal_early_trades` | 116 | 65 | 56.0% | 73 |
| `dev_holdings` | 13 | 1 | 7.7% | 7 |
| `holder_concentration` | 95 | 7 | 7.4% | 94 |
| `mint_authority_live` | 189 | 0 | **0.0%** | 0 |
| `freeze_authority_live` | 189 | 0 | **0.0%** | 0 |
| `risky_token_extension` | 20 | 0 | **0.0%** | 0 |

Verdicts: 109 clear, 73 watch, 7 risky, 0 avoid.

## What this says

**The weighting is close to inverted.** The two heaviest rules — mint authority
(30) and freeze authority (20) — did not fire once in 189 evaluations, and the
extension rule did not fire in 20. Meanwhile the three lightest-weighted rules
fire on 75–91% of pools. The score is therefore driven almost entirely by
"thin and few holders", which is true of essentially every pool in the feed, so
it separates almost nothing.

The cause is the population, not the rules. Jupiter's recent-mint feed is
overwhelmingly pump.fun launches, and that launchpad revokes both authorities
at mint and seeds a thin pool from a serial deployer by design. Screening a
homogeneous population against absolute thresholds cannot produce a spread.

A 0% rate is not a reason to delete a rule. Mint authority, freeze authority
and permanent delegate are rare-but-critical signals: the right behaviour for
them is to sit silent and fire loudly on the outlier. They should stay heavy
and stay quiet. The problem is the rules that are supposed to carry the
everyday signal.

## What to change (before the 10 Dec backtest)

1. **Make the everyday thresholds relative, not absolute.** Score a pool's
   liquidity and holder count against the percentile of the current cohort
   rather than a fixed $5,000 / 25 holders. "Bottom decile of today's new
   pools" is information; "under $5,000" is a near-constant.
2. **Raise `serial_deployer` sharply.** The median deployer in this feed has
   hundreds of prior mints; 10 is noise. Set the threshold from the observed
   distribution, not from intuition.
3. **Widen discovery past pump.fun** so the authority and extension rules meet
   a population where they can fire. Raydium and Orca listings are the obvious
   second source.
4. **Fill `holder_concentration`.** Skipped on 94 of 95, because Jupiter has no
   top-holder share. Either take it from the Analyst-tier CoinGecko endpoint or
   compute it from `getTokenLargestAccounts` over Solana RPC, which is free and
   is the better answer for a project that should not depend on one vendor.

## Method note

Firing rates are computed from stored rows, not from a sampled re-run, so they
cover exactly the pools the scout actually saw. Assessments are deduplicated —
only a changed result is stored — so a pool that sat unchanged in the feed is
counted once rather than once per scan.
