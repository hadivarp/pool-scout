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

## Backtest — 12 Dec 2026, n=22,376 labelled pools

Taken 2026-12-12T11:06Z against the live database. Every pool is scored on the
**first** assessment it ever received, so the score being graded is the one the
scout produced at discovery, before the outcome existed.

A calibration file written on 8 Dec (`/opt/poolscout/calibration.txt`, n=1,511)
was superseded rather than used. Its sample was 21× smaller and its base rate
was 71%, an artefact of settling order: pools that rug settle within hours while
survivors need the full 24 h to confirm, so an early sample is mostly rugs. By
12 Dec the base rate had fallen to 37.7% and stabilised. The 8 Dec file is left
in place as the record of that run; the numbers below replace it.

### Labels

| label | n | share |
|---|---:|---:|
| `rug` | 4,719 | 19.4% |
| `gone` | 3,713 | 15.3% |
| `survived` | 13,944 | 57.3% |
| `pending` | 1,958 | 8.0% |

Those shares are of all **24,334 labelled** pools, `pending` included. Of the
**22,376 settled** pools — the denominator everything below uses — the split is
21.1% `rug`, 16.6% `gone`, 62.3% `survived`, which reconciles with the 37.7%
base rate (21.1 + 16.6). Quote the settled shares against a settled n and the
labelled shares against a labelled n; mixing the two understates every rate.

27,629 pools tracked; 22,033 reached a `t24h` checkpoint. Scorable sample
n=22,376 — settled pools that also carry a first assessment.

### Cut 1 — default: positive class `rug+gone`, base rate 37.7% (8,432/22,376)

Lift is the rule's hit rate over the base rate. **1.0 means firing told you nothing.**

| rule | evaluated n | fired | precision % | recall % | lift |
|---|---:|---:|---:|---:|---:|
| `holder_concentration` | 74 | 3 | 100 | 4.1 | 2.65 |
| `risky_token_extension` | 22,239 | 126 | 69.8 | 1.1 | **1.85** |
| `dev_holdings` | 11,347 | 1,136 | 46.1 | 11.9 | **1.22** |
| `abnormal_early_trades` | 13,435 | 7,886 | 46.1 | 60.8 | **1.22** |
| `freeze_authority_live` | 22,376 | 40 | 42.5 | 0.2 | 1.13 |
| `serial_deployer` | 22,239 | 16,030 | 36.7 | 70.9 | 0.97 |
| `thin_liquidity` | 19,615 | 17,981 | 36.4 | 83.5 | 0.97 |
| `few_holders` | 21,603 | 20,067 | 35.1 | 86.9 | 0.93 |
| `mint_authority_live` | 22,376 | 36 | 16.7 | 0.1 | 0.44 |

### Cut 2 — `--rug-only`, base rate 21.1% (4,719/22,376)

Drops tokens that merely stopped being returned by the feed.

| rule | evaluated n | fired | precision % | recall % | lift |
|---|---:|---:|---:|---:|---:|
| `holder_concentration` | 74 | 3 | 66.7 | 18.2 | 3.16 |
| `risky_token_extension` | 22,239 | 126 | 65.9 | 1.8 | **3.12** |
| `dev_holdings` | 11,347 | 1,136 | 33.7 | 13.4 | **1.60** |
| `freeze_authority_live` | 22,376 | 40 | 32.5 | 0.3 | 1.54 |
| `abnormal_early_trades` | 13,435 | 7,886 | 28.9 | 60.2 | **1.37** |
| `serial_deployer` | 22,239 | 16,030 | 19.9 | 67.8 | 0.94 |
| `thin_liquidity` | 19,615 | 17,981 | 19.5 | 74.8 | 0.92 |
| `few_holders` | 21,603 | 20,067 | 18.5 | 80.4 | 0.88 |
| `mint_authority_live` | 22,376 | 36 | 11.1 | 0.1 | 0.53 |

Restricting the positive class to confirmed rugs *raises* every informative
rule's lift and lowers every uninformative one. The ordering is unchanged. That
is the result holding up under a stricter definition of the thing being
predicted, not a different result.

### Cut 3 — `--no-backfilled`, n=22,202, base rate 37.2% (8,258/22,202)

Drops the 174 recovered t0 rows, which carry liquidity but no price and so can
only ever trigger the liquidity half of the rug test.

| rule | evaluated n | fired | precision % | recall % | lift |
|---|---:|---:|---:|---:|---:|
| `risky_token_extension` | 22,202 | 126 | 69.8 | 1.1 | 1.88 |
| `dev_holdings` | 11,328 | 1,135 | 46.1 | 11.9 | 1.24 |
| `abnormal_early_trades` | 13,324 | 7,831 | 45.7 | 61.1 | 1.23 |
| `freeze_authority_live` | 22,202 | 40 | 42.5 | 0.2 | 1.14 |
| `serial_deployer` | 22,202 | 16,005 | 36.6 | 70.9 | 0.98 |
| `thin_liquidity` | 19,442 | 17,824 | 35.9 | 83.3 | 0.97 |
| `few_holders` | 21,566 | 20,036 | 35.0 | 86.9 | 0.94 |
| `mint_authority_live` | 22,202 | 36 | 16.7 | 0.1 | 0.45 |

The 174 backfilled rows move no rule by more than 0.03 of lift. They are not
load-bearing. `holder_concentration` **does not appear in this cut at all** —
all 74 of its evaluated rows sit on backfilled pools, so it has no
non-backfilled evidence whatsoever.

### Score threshold sweep (cut 1)

| score ≥ | flagged | tp | fp | precision % | recall % |
|---:|---:|---:|---:|---:|---:|
| 0 | 22,376 | 8,432 | 13,944 | 37.7 | 100 |
| 15 | 19,119 | 7,018 | 12,101 | 36.7 | 83.2 |
| 25 | 13,264 | 5,016 | 8,248 | 37.8 | 59.5 |
| 35 | 6,467 | 2,864 | 3,603 | 44.3 | 34.0 |
| 40 | 4,404 | 1,989 | 2,415 | 45.2 | 23.6 |
| 50 | 420 | 197 | 223 | 46.9 | 2.3 |

**The composite score barely separates.** Precision runs 36.6–37.8% from
threshold 0 to 30 — identical to the 37.7% base rate — and only reaches 45% at
a threshold that keeps 24% of rugs. Cut 3's sweep is within 0.3 pp of this
throughout. This is the expected consequence of the weighting being wrong, and
it is the thing the reweighting below is meant to fix.

## Reweighting, 12 Dec — what changed and what deliberately did not

Weights are set from measured lift, per `docs/BACKTEST.md`, not from how often
a rule fires. For the five rules with ample n, `round(68 × (lift − 1))`
reproduces the existing 15 for the two informative rules and collapses the
three uninformative ones; they are floored at 2–3 rather than 0 so they still
contribute corroborating detail without driving a verdict.

| rule | fired n | lift | weight | change |
|---|---:|---:|---:|---|
| `thin_liquidity` | 17,981 | 0.97 | 15 → **3** | cut |
| `serial_deployer` | 16,030 | 0.97 | 15 → **3** | cut |
| `few_holders` | 20,067 | 0.93 | 10 → **2** | cut |
| `abnormal_early_trades` | 7,886 | 1.22 | 15 | unchanged, earning it |
| `dev_holdings` | 1,136 | 1.22 | 15 | unchanged, earning it |
| `risky_token_extension` | 126 | 1.85 | 30 | unchanged, earning it |
| `holder_concentration` | 3 | 2.65 | 15 | **n too thin — not read** |
| `freeze_authority_live` | 40 | 1.13 | 20 | unchanged by policy |
| `mint_authority_live` | 36 | 0.44 | 30 | unchanged by policy |

**The three loudest rules were the three worthless ones.** `thin_liquidity`,
`few_holders` and `serial_deployer` fire on 72–93% of pools and carry a lift at
or below 1.0 — `few_holders` at 0.93 is marginally *anti*-predictive. Between
them they contributed 40 of the available 100 points, which is why the score
tracked the base rate. The 7 Dec writeup predicted this from firing rates
alone; the backtest measured it.

**What was not reweighted, and why.**

- `holder_concentration` fired **3 times**. A 100% precision on 3 observations
  is not a finding, it is three observations. It keeps its weight of 15 by
  default, and no claim is made for it.
- `mint_authority_live` (36 fires) and `freeze_authority_live` (40 fires) stay
  heavy at 30 and 20 despite lifts of 0.44 and 1.13. A signal that fires on one
  pool in 600 cannot demonstrate lift in a sample of this shape, and a
  rare-but-critical rule firing silently is the behaviour it was designed for.
  Discovering a weight is unmeasurable is not discovering it is wrong.
- `risky_token_extension` is the one rare rule that *did* clear the bar: 126
  fires, 69.8% precision, lift 1.85 rising to 3.12 on rugs only. It keeps 30 on
  evidence rather than on policy.

**One band moved, and it was not a tuning decision.** Cutting the everyday
rules from 40 points to 8 deflates every score that relied on them, including
the worst case the scout can observe: mint authority live *and* freeze
authority live *and* an all-but-empty pool scored 65 before and 53 after,
dropping it from `avoid` to `risky`. That is an artefact of rescaling, not a
finding. The `avoid` boundary therefore moves 60 → **50**, which is exactly
"both critical authorities are live" (30 + 20) — anchored to what the score
means rather than fitted to the data. `watch` (15) and `risky` (35) are
unchanged. Under the new scale the ladder reads: the three gutted rules
together reach 8 and stay `clear`; `abnormal_early_trades` alone reaches
`watch`; it plus `dev_holdings` reaches `risky`.

**Not yet measured.** The remaining band boundaries (15/35) have not been re-derived
against the new weights. The sweep above grades the *old* scorer, and
re-scoring history under today's weights would break the guarantee that a
stored finding is what the scout actually said at the time. The new weights
will become measurable on assessments taken from 12 Dec onward.

### Limits, restated from `docs/BACKTEST.md`

- **One launchpad.** The feed is overwhelmingly pump.fun, so these results
  generalise to that population and not obviously past it.
- **Survivorship in the feed itself.** A token that died before the scout first
  saw it never enters the sample.
- **Settling order.** `pending` is down to 8.0%, but the remaining unsettled
  pools skew toward survivors; the base rate may drift up slightly again.
- **`abnormal_early_trades` carries the trade-count caveat** recorded above:
  its rows were computed under the old handling, and 3.9% of them would be
  classified differently today.
