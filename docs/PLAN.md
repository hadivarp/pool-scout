# Plan to 15 Dec 2026, 23:59 UTC

Submission package complete by **14 Dec**, leaving 15 Dec as pure buffer.
Track: Long Tail — AI Agents. Winners announced 22 Dec.

| Day | Goal | Done when |
|---|---|---|
| **Sun 7** (today) | Rules engine + live scan | ✅ 5 rules, 8 tests passing, live scan against real pools verified |
| | Postgres + Telegram wired | `npm run migrate` clean; first real brief lands in Telegram |
| **Mon 8** | Persistence + scheduler, deployed | systemd timer on the server scanning every 5 min, 24h of data accumulating |
| **Tue 9** | Holder rule on real data; Token-2022 extension rule (transfer fee, permanent delegate) | `holder_concentration` no longer reports "not evaluated" |
| **Wed 10** | **Backtest pass** — label 8–9 Dec pools by what actually happened, tune thresholds, record precision | A table in `docs/EVALUATION.md` with real hit rates |
| **Thu 11** | Live link: read-only web view of the last 24h of briefs, with attribution + logo | Public URL a judge can open |
| **Fri 12** | **Analyst key deadline 23:59 UTC.** Verify key, `COINGECKO_TIER=pro`, re-run. Feature freeze | Pro tier scan succeeds; no new features after today |
| **Sat 13** | README final, 2–4 screenshots, fresh-clone run-through, secret scan | A clean clone runs from the README alone |
| **Sun 14** | Record ≤3-min demo video, upload, **submit on Earn** | Submission confirmed |
| **Mon 15** | Buffer only — fix breakage, nothing new | Deadline 23:59 UTC |

## Why day 10 matters most

225 submissions were already on this track when we started. Most hackathon
entries demo a happy path. The thing almost nobody does, and the thing this
track explicitly asks for — *"does it act reliably on its own, and are its
answers grounded in data?"* — is showing measured behaviour on real data over
days. The backtest is the differentiator; protect that day.

## Fixed external dates

- **12 Dec 23:59 UTC** — CoinGecko Analyst access form closes
- **15 Dec 23:59 UTC** — submission closes
- **22 Dec** — winners announced
- **31 Dec** — complimentary Analyst key expires

---

## Tonight's calibration run (8 Dec) — runbook

Written so a session with no memory of today can finish it. **Do not touch any
rule weight until the sample below exists**; before it does, every rule scores
100% precision by construction because the sample holds no negatives.

### Why there is a wait

A `survived` label needs a `t24h` checkpoint, and `t24h` falls due 24 h after a
pool is first seen. Tracking began 7 Dec 11:50 UTC, so the first label was due
8 Dec 11:50 UTC and the sample fills at ~240 pools/hour after that.

| t24h labels | UTC | Tehran |
|---:|---|---|
| 350 | 13:03 | 16:33 |
| 1,000 (**the bar**) | 15:42 | **19:12** |
| 1,500 | 17:48 | 21:18 |

At n≈1,000 the base rate is ~19%, which gives ~190 positives against ~810
negatives, and fired cells of 700+ for the four everyday rules.

### Check the sample is actually there

Log in to the host as root with the key you normally use for it (the path is
deliberately not written down here), then:

```
sudo -u poolscout bash -c 'cd /opt/poolscout/app; set -a; . ./.env; set +a; \
  psql "$DATABASE_URL" -At -c "select count(*) from observations where checkpoint='"'"'t24h'"'"'"'
```

### Run all three cuts, as the poolscout user

```
sudo -u poolscout bash -c 'cd /opt/poolscout/app; set -a; . ./.env; set +a; node dist/outcomes/calibrate.js'
sudo -u poolscout bash -c 'cd /opt/poolscout/app; set -a; . ./.env; set +a; node dist/outcomes/calibrate.js --rug-only'
sudo -u poolscout bash -c 'cd /opt/poolscout/app; set -a; . ./.env; set +a; node dist/outcomes/calibrate.js --no-backfilled'
```

Default headline is `rug+gone`. `--rug-only` drops the tokens that merely
stopped being returned. `--no-backfilled` drops the 174 recovered t0 rows,
which carry liquidity but no price and so can only ever trigger the liquidity
half of the rug test. Report all three with `n` beside every number.

### Then

1. Write the numbers into `docs/EVALUATION.md` under a dated heading, with `n`
   on every figure and the limits from `docs/BACKTEST.md` restated.
2. `holder_concentration` and `risky_token_extension` will still be too thin to
   read — say so rather than quoting their numbers as findings.
3. Leave `mint_authority_live` and `freeze_authority_live` heavy even at zero
   observed lift. A signal that fires on one pool in a thousand cannot show
   lift in a sample this size.
4. The published page picks the table up on its next hourly run; nothing to do.
5. `scripts/ship.sh "<subject>"` — the gate must pass before anything is pushed.
