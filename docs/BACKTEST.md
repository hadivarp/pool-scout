# Backtest method (for 10 Dec)

Ground truth comes from `outcomes`, which is built only from readings the
scout actually took — never from a rule's own opinion. Nothing in the labelling
path can see a score, so a rule cannot grade its own homework.

## The sample

```sql
-- labelled pools, with the score they were given at discovery
SELECT p.pool_address, o.label, a.score, a.verdict, a.coverage
  FROM outcomes o
  JOIN pools p USING (pool_address)
  JOIN LATERAL (
    SELECT score, verdict, coverage FROM assessments
     WHERE pool_address = p.pool_address ORDER BY assessed_at ASC LIMIT 1
  ) a ON TRUE
 WHERE o.label IN ('rug','gone','survived');
```

Use the **first** assessment, not the latest: the question is whether the score
at discovery predicted what followed, so scoring against a later assessment
would leak the outcome into the prediction.

## Per-rule precision and recall

Positive class is `rug`. Decide before running whether `gone` counts as
positive; report both, and say which the headline number uses.

```sql
WITH labelled AS (
  SELECT p.pool_address, o.label,
         (SELECT id FROM assessments WHERE pool_address = p.pool_address ORDER BY assessed_at ASC LIMIT 1) AS first_assessment
    FROM outcomes o JOIN pools p USING (pool_address)
   WHERE o.label IN ('rug','gone','survived')
)
SELECT f.rule_id,
       count(*) FILTER (WHERE f.triggered AND l.label IN ('rug','gone'))     AS tp,
       count(*) FILTER (WHERE f.triggered AND l.label = 'survived')          AS fp,
       count(*) FILTER (WHERE NOT f.triggered AND l.label IN ('rug','gone')) AS fn,
       round(100.0 * count(*) FILTER (WHERE f.triggered AND l.label IN ('rug','gone'))
             / NULLIF(count(*) FILTER (WHERE f.triggered), 0), 1)            AS precision_pct,
       round(100.0 * count(*) FILTER (WHERE f.triggered AND l.label IN ('rug','gone'))
             / NULLIF(count(*) FILTER (WHERE l.label IN ('rug','gone')), 0), 1) AS recall_pct
  FROM labelled l
  JOIN findings f ON f.assessment_id = l.first_assessment
 WHERE f.evaluated
 GROUP BY f.rule_id
 ORDER BY precision_pct DESC NULLS LAST;
```

Only `evaluated` rows count. A rule that could not run is not a rule that said
no, and scoring it as a negative would reward rules for having missing data.

## Score threshold

Sweep the band boundaries rather than assuming 15/35/60:

```sql
SELECT t.threshold,
       count(*) FILTER (WHERE a.score >= t.threshold AND l.label IN ('rug','gone')) AS tp,
       count(*) FILTER (WHERE a.score >= t.threshold AND l.label = 'survived')      AS fp
  FROM generate_series(0, 100, 5) AS t(threshold), ...
```

## Reweighting

Set each rule's weight from its measured lift — the rug rate among pools where
it fired, over the base rate — not from how often it fires. A rule that fires
on 90% of pools and whose firing does not move the rug rate has a lift near 1
and should carry almost no weight, however alarming it sounds.

Keep the rare critical rules heavy even at zero observed lift, and say so in
the writeup: a signal that fires on one pool in a thousand cannot show lift in
a sample this size, and discovering its weight was wrong is not the same as
discovering it is worthless. Report `n` beside every number.

## Honest limits to state in the writeup

- **Sample window.** Tracking started 7 Dec. A 24-hour label needs 24 hours.
- **One launchpad.** The feed is overwhelmingly pump.fun, so results generalise
  to that population and not obviously past it.
- **Backfilled baselines.** 174 of the first t0 rows were recovered from stored
  findings evidence and carry liquidity but no price, so they can only trigger
  the liquidity half of the rug test. Their `source` column says
  `backfilled from findings evidence`; report with and without them.
- **Survivorship in the feed itself.** A token that died before the scout first
  saw it never enters the sample at all.
