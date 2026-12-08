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

## Data defect found and fixed, 8 Dec — `abnormal_early_trades` trade counts

Spotted from the published page: every pool showed `"sellers":0` beside
`"sells":35` or worse. Impossible on its face, so it was investigated before
anything was tuned.

**What it actually was.** Jupiter's `stats1h` reports `numTraders` — one count
of distinct wallets — plus `numNetBuyers`, and *no* buyer/seller split; there
is no `numSellers` field in the response. The provider was storing `numTraders`
in `buyers` and a hard `0` in `sellers`, so `buyers + sellers` summed to the
correct distinct-wallet count by cancellation.

**So the ratio was not inflated.** The churn check divides trades by that sum,
and the sum was right. The first hypothesis — that a zero `sellers` was
inflating trades-per-wallet across the board — does not survive contact with
the arithmetic. What the shape did cause was real but narrower:

- it published evidence that cannot be reconciled by a reader, which for a
  project whose whole claim is "every score cites the field behind it" is a
  defect in the deliverable even when the number is right;
- it would have double counted the moment any source filled both sides;
- and when `numTraders` was *absent*, `buyers` fell to 0, the churn half was
  skipped silently, and the rule could still record a **pass** — a missing
  input reading as a clean result, which is the one thing this project says it
  never does.

**The fix.** `transactions` now carries `traders: number | null` and no fake
side split. A count that is absent, zero against real trades, or larger than
the number of trades is treated as unknown, not as zero. If neither the trader
count nor the reserve is usable the rule reports itself not evaluated; if only
one half can be judged it is judged and the gap is stated in the explanation.
Five tests cover those cases.

**What it means for the backtest.** Measured over the 4,706 stored findings
that carry trade counts:

| | n | share |
|---|---:|---:|
| unaffected — identical under old and new logic | 4,522 | 96.1% |
| trader count absent | 162 | 3.4% |
| trader count larger than the trade count | 22 | 0.5% |
| of the absent, recorded as an evaluated **pass** | 11 | 0.2% |

So `abnormal_early_trades` numbers in the calibration below **can be read**,
with two caveats stated plainly: they were computed from first assessments
taken under the old handling, and 184 of 4,706 of its rows (3.9%) would be
classified differently today — 11 of them moving from "pass" to "not
evaluated". The fix changes scans from 8 Dec onward; it does not rewrite the
stored findings the backtest scores against, and they were deliberately not
back-edited, because re-deriving a past finding from today's code would break
the one guarantee the evidence trail exists to give.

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
   top-holder share.

   **Correction, 8 Dec.** An earlier draft of this item said the share could be
   computed from `getTokenLargestAccounts` over Solana RPC, "which is free".
   That is wrong. It is an *indexed* method, and every keyless provider gates
   it: `api.mainnet-beta.solana.com` answers `429 Too many requests for a
   specific RPC call` on every attempt from two different addresses, while
   `getAccountInfo` on the same endpoint answers normally; publicnode requires
   a personal token for indexed requests, dRPC says the method needs a paid
   plan, Ankr returns 403. The method is free of charge only on an endpoint you
   have a key for.

   The code path is written and tested regardless, and reads the share from
   chain the moment `SOLANA_INDEXED_RPC_URL` names an endpoint that will serve
   the method. Until then the rule keeps reporting itself as not evaluated,
   which is the correct behaviour: the alternative is a rule that quietly reads
   as a pass. The remaining options are a free keyed RPC tier, or the
   Analyst-tier CoinGecko top-holders endpoint once that key arrives on 12 Dec.

   One design note worth keeping whichever source wins: the largest token
   account on a fresh launch is the pool's own vault, so a naive reading makes
   every pool look like it has a 90% holder. The implementation resolves each
   top account's owner and excludes any owner that is not itself owned by the
   System Program, then reports the excluded share as `programOwnedPct`
   alongside the wallet share — "90% sits in the curve" and "90% sits in one
   wallet" are opposite findings and must not render the same.

## Method note

Firing rates are computed from stored rows, not from a sampled re-run, so they
cover exactly the pools the scout actually saw. Assessments are deduplicated —
only a changed result is stored — so a pool that sat unchanged in the feed is
counted once rather than once per scan.
